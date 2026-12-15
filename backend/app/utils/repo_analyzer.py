import asyncio
import base64
import json
import os
import re
import stat
import subprocess
from typing import Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import models
from app.utils.encryption import decrypt_pat

WORKSPACES_DIR = os.path.realpath(
    os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "workspaces")
)

_SLUG_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
_BRANCH_RE = re.compile(r"^[A-Za-z0-9._/-]+$")


def validate_slug(value: str, label: str = "identifier") -> str:
    cleaned = (value or "").strip()
    if not cleaned or cleaned in {".", ".."} or not _SLUG_RE.match(cleaned):
        raise ValueError(f"Invalid {label}")
    return cleaned


def validate_repo_name(repo_name: str) -> str:
    cleaned = (repo_name or "").strip()
    if not _REPO_RE.match(cleaned):
        raise ValueError("Invalid repository name; expected 'owner/repo'")
    owner, repo = cleaned.split("/", 1)
    validate_slug(owner, "repository owner")
    validate_slug(repo, "repository name")
    return cleaned


def validate_branch_name(branch_name: str) -> str:
    cleaned = (branch_name or "").strip()
    if not cleaned or ".." in cleaned or cleaned.startswith("-") or not _BRANCH_RE.match(cleaned):
        raise ValueError("Invalid branch name")
    return cleaned


def safe_workspace_path(folder_name: str) -> str:
    safe_name = validate_slug(folder_name, "workspace directory")
    target = os.path.join(WORKSPACES_DIR, safe_name)
    if os.path.realpath(target) != target:
        raise ValueError("Invalid workspace path")
    return target


def git_auth_env(pat: Optional[str]) -> Optional[Dict[str, str]]:
    """Build subprocess environment supplying GitHub token via HTTP header (never disk or argv)."""
    if not pat:
        return None
    basic_token = base64.b64encode(f"x-access-token:{pat}".encode("utf-8")).decode("ascii")
    env = os.environ.copy()
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GIT_CONFIG_COUNT"] = "1"
    env["GIT_CONFIG_KEY_0"] = "http.https://github.com/.extraheader"
    env["GIT_CONFIG_VALUE_0"] = f"AUTHORIZATION: basic {basic_token}"
    return env


def _sync_run_cmd(args: List[str], cwd: Optional[str] = None, env: Optional[Dict[str, str]] = None) -> Tuple[int, str, str]:
    try:
        res = subprocess.run(
            args,
            cwd=cwd,
            env=env,
            shell=False,
            capture_output=True,
            text=True,
            timeout=120,
            errors="ignore",
        )
        return res.returncode, res.stdout, res.stderr
    except Exception as e:
        return 1, "", str(e)


async def run_cmd_async(args: List[str], cwd: Optional[str] = None, env: Optional[Dict[str, str]] = None) -> Tuple[int, str, str]:
    return await asyncio.to_thread(_sync_run_cmd, args, cwd, env)


def generate_tree(dir_path: str, max_depth: int = 3) -> str:
    """Generate a compact directory tree using stdlib os.walk."""
    if not os.path.exists(dir_path):
        return ""
    ignore = {".git", "node_modules", "venv", ".venv", "__pycache__", "dist", "build", ".next"}
    lines: List[str] = []
    base_depth = dir_path.rstrip(os.sep).count(os.sep)
    for root, dirs, files in os.walk(dir_path):
        dirs[:] = [d for d in sorted(dirs) if d not in ignore]
        depth = root.count(os.sep) - base_depth
        if depth > max_depth:
            dirs[:] = []
            continue
        indent = "  " * depth
        if depth > 0:
            lines.append(f"{indent}- {os.path.basename(root)}/")
        for f in sorted(files):
            lines.append(f"{indent}  - {f}")
    return "\n".join(lines[:100]) + "\n"


def _read_checkout_file(repo_dir: str, filename: str, limit: int) -> Optional[str]:
    """Read a bounded excerpt from an ordinary top-level checkout file."""
    path = os.path.abspath(os.path.join(repo_dir, filename))
    if os.path.realpath(path) != path:
        return None
    try:
        entry = os.lstat(path)
        if not stat.S_ISREG(entry.st_mode):
            return None
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        with os.fdopen(os.open(path, flags), "r", encoding="utf-8") as stream:
            if not os.path.samestat(entry, os.fstat(stream.fileno())):
                return None
            return stream.read(limit)
    except (OSError, UnicodeError):
        return None


def get_readme_content(repo_dir: str) -> str:
    for filename in ["README.md", "readme.md", "README.txt", "README"]:
        excerpt = _read_checkout_file(repo_dir, filename, 2000)
        if excerpt is not None:
            return excerpt
    return "No README content found."


async def _invoke_nova_for_analysis(repo_name: str, tree: str, readme: str) -> str:
    """Generates a deep technical context summary of the repository using the unified AI engine."""
    try:
        from app.services.ai_service import call_ai_engine

        system_prompt = (
            f"You are a Senior Software Architect analyzing the repository '{repo_name}'.\n"
            f"Based on the repository's file structure and README below, formulate a detailed but concise project context.\n"
            f"Include:\n1. Tech stack and frameworks.\n2. Key directories and their assumed roles based on standard architecture.\n"
            f"3. Any important entry points or configuration files.\n"
            f"This summary will be injected into future AI chats to help a user contribute to this exact repository.\n"
            f"Output purely the analysis, no conversational filler."
        )
        user_msg = f"FILE TREE:\n{tree}\n\nREADME EXCERPT:\n{readme}\n\nPlease provide the structural analysis."

        return call_ai_engine(
            messages=[{"role": "user", "content": user_msg}],
            system_prompt=system_prompt,
            temperature=0.3,
            max_tokens=1500,
        )
    except Exception as e:
        print(f"Error invoking AI engine for static analysis: {e}")
        return "Could not generate deep structural analysis at this time."


async def _invoke_nova_for_diff_summary(diff_str: str) -> str:
    """Generates a short concise summary of a git diff using the unified AI engine."""
    if not diff_str.strip():
        return "No significant code changes found."

    try:
        from app.services.ai_service import call_ai_engine

        system_prompt = (
            "You are an expert code reviewer.\n"
            "Formulate a highly concise, 1-2 sentence technical summary of the git diff provided.\n"
            "Focus purely on what the code changes actually accomplish without conversational filler."
        )
        user_msg = f"GIT DIFF:\n```diff\n{diff_str}\n```\n\nPlease summarize these code changes."

        return call_ai_engine(
            messages=[{"role": "user", "content": user_msg}],
            system_prompt=system_prompt,
            temperature=0.2,
            max_tokens=300,
        )
    except Exception as e:
        print(f"Error invoking AI engine for diff summary: {e}")
        return "Could not summarize the recent commit diff."


async def analyze_and_cache_repo(repo_name: str, db: Session) -> str:
    """Returns the cached analysis, or generates and stores one."""
    validated_repo = validate_repo_name(repo_name)
    cached = db.query(models.RepoAnalysis).filter(models.RepoAnalysis.repo_name == validated_repo).first()
    if cached:
        return cached.system_prompt_context

    os.makedirs(WORKSPACES_DIR, exist_ok=True)
    repo_dir = safe_workspace_path(validated_repo.replace("/", "_"))

    if not os.path.exists(repo_dir):
        clone_url = f"https://github.com/{validated_repo}.git"
        code, _, _ = await run_cmd_async(
            ["git", "clone", "--depth", "1", clone_url, os.path.basename(repo_dir)],
            cwd=WORKSPACES_DIR,
        )
        print(f"Clone result: code={code}")

    tree = generate_tree(repo_dir)
    readme = get_readme_content(repo_dir)
    analysis_str = await _invoke_nova_for_analysis(validated_repo, tree, readme)

    new_analysis = models.RepoAnalysis(repo_name=validated_repo, system_prompt_context=analysis_str)
    try:
        db.add(new_analysis)
        db.commit()
    except IntegrityError:
        db.rollback()

    return analysis_str


async def _resolve_user_github_credentials(user_email: str, db: Session) -> Tuple[Optional[str], Optional[str]]:
    import httpx

    clean_email = (user_email or "").strip().lower()
    user_record = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    if not user_record or not user_record.github_pat:
        return None, None
    try:
        decrypted_pat = decrypt_pat(user_record.github_pat)
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.get(
                "https://api.github.com/user",
                headers={"Authorization": f"Bearer {decrypted_pat}", "User-Agent": "Vectr-App"},
            )
            if res.status_code == 200:
                login = res.json().get("login")
                if login:
                    return validate_slug(login, "GitHub username"), decrypted_pat
    except Exception as e:
        print(f"Error fetching github username: {e}")
    return None, None


def _static_test_inventory(repo_dir: str) -> str:
    """Safely inventory test configuration/files without executing untrusted repository code."""
    test_signals: List[str] = []
    manifest = _read_checkout_file(repo_dir, "package.json", 256 * 1024 + 1)
    if manifest and len(manifest) <= 256 * 1024:
        try:
            pkg = json.loads(manifest)
            if "test" in pkg.get("scripts", {}):
                test_signals.append(f"package.json test script defined (`{pkg['scripts']['test']}`)")
        except Exception:
            pass

    for marker in ("pytest.ini", "pyproject.toml", "tests", "test"):
        if os.path.exists(os.path.join(repo_dir, marker)):
            test_signals.append(f"Found `{marker}`")

    if not test_signals:
        return "No standard test runner configuration detected. Run tests locally in your dev environment."
    return (
        "Automated execution of untrusted fork code is disabled on the API host for security.\n"
        + "Detected test artifacts: " + "; ".join(test_signals) + ".\n"
        + "Please run tests locally and paste or summarize the results if needed."
    )


async def evaluate_local_commits(repo_name: str, issue_number: int, user_email: str, db: Session) -> str:
    """Checks the issue branch for commits on the user's fork and summarizes the diff safely."""
    validated_repo = validate_repo_name(repo_name)
    if not isinstance(issue_number, int) or issue_number <= 0:
        return ""
    repo_short_name = validated_repo.split("/", 1)[1]

    github_username, decrypted_pat = await _resolve_user_github_credentials(user_email, db)
    if not github_username or not decrypted_pat:
        return ""

    os.makedirs(WORKSPACES_DIR, exist_ok=True)
    repo_dir = safe_workspace_path(f"{github_username}_{repo_short_name}")
    env = git_auth_env(decrypted_pat)

    if not os.path.exists(repo_dir):
        clone_url = f"https://github.com/{github_username}/{repo_short_name}.git"
        code, _, _ = await run_cmd_async(
            ["git", "clone", clone_url, os.path.basename(repo_dir)],
            cwd=WORKSPACES_DIR,
            env=env,
        )
        if code != 0:
            return ""

    branch_name = validate_branch_name(f"fix/issue-{issue_number}")

    await run_cmd_async(["git", "fetch", "origin"], cwd=repo_dir, env=env)

    code, out, _ = await run_cmd_async(["git", "branch", "--list", branch_name], cwd=repo_dir)
    if not out.strip():
        chk_code, _, _ = await run_cmd_async(
            ["git", "checkout", "-b", branch_name, f"origin/{branch_name}"],
            cwd=repo_dir,
        )
        if chk_code != 0:
            return ""
    else:
        await run_cmd_async(["git", "checkout", branch_name], cwd=repo_dir)
        await run_cmd_async(["git", "pull", "origin", branch_name], cwd=repo_dir, env=env)

    code, def_branch_out, _ = await run_cmd_async(["git", "symbolic-ref", "refs/remotes/origin/HEAD"], cwd=repo_dir)
    default_branch = "main" if code != 0 else validate_branch_name(def_branch_out.strip().split("/")[-1])

    code, diff_out, _ = await run_cmd_async(["git", "diff", f"{default_branch}...{branch_name}"], cwd=repo_dir)
    if not diff_out.strip() or code != 0:
        return ""

    diff_str = diff_out[:3000] + ("\n...diff truncated..." if len(diff_out) > 3000 else "")
    test_results = _static_test_inventory(repo_dir)

    try:
        diff_summary = await _invoke_nova_for_diff_summary(diff_str)
    except Exception as e:
        diff_summary = f"Summary failed: {e}. Raw diff truncated length: {len(diff_str)}"

    return (
        f"\n\n--- LOCAL COMMIT ANALYSIS ---\n"
        f"The user has created local commits on branch '{branch_name}'.\n"
        f"AI Summary of Code Changes:\n{diff_summary}\n\n"
        f"Test Environment Check:\n{test_results}\n"
    )


async def _resolve_repo_context(repo_name: str, issue_number: int, user_email: str, db: Session):
    """Helper: resolves workspace dir, default branch, and target branch for diff operations."""
    validated_repo = validate_repo_name(repo_name)
    if not isinstance(issue_number, int) or issue_number <= 0:
        return None, None, None
    repo_short_name = validated_repo.split("/", 1)[1]

    github_username, _ = await _resolve_user_github_credentials(user_email, db)
    if not github_username:
        return None, None, None

    repo_dir = safe_workspace_path(f"{github_username}_{repo_short_name}")
    if not os.path.exists(repo_dir):
        return None, None, None

    branch_name = validate_branch_name(f"fix/issue-{issue_number}")
    code, def_branch_out, _ = await run_cmd_async(["git", "symbolic-ref", "refs/remotes/origin/HEAD"], cwd=repo_dir)
    default_branch = "main" if code != 0 else validate_branch_name(def_branch_out.strip().split("/")[-1])
    return repo_dir, default_branch, branch_name


async def get_local_diff_stat(repo_name: str, issue_number: int, user_email: str, db: Session) -> str:
    """Gets the git diff --stat for the user's issue branch against the default branch."""
    repo_dir, default_branch, branch_name = await _resolve_repo_context(repo_name, issue_number, user_email, db)
    if not repo_dir:
        return "No local checkout found. Make sure you have opened this issue in VS Code."

    code, diff_out, _ = await run_cmd_async(["git", "diff", "--stat", f"{default_branch}...{branch_name}"], cwd=repo_dir)
    return diff_out.strip() if diff_out.strip() and code == 0 else "No code changes detected yet."


async def get_local_diff_patch(repo_name: str, issue_number: int, user_email: str, db: Session) -> str:
    """Gets the full git diff (patch) for the user's issue branch against the default branch."""
    repo_dir, default_branch, branch_name = await _resolve_repo_context(repo_name, issue_number, user_email, db)
    if not repo_dir:
        return ""

    code, diff_out, _ = await run_cmd_async(["git", "diff", f"{default_branch}...{branch_name}"], cwd=repo_dir)
    if not diff_out.strip() or code != 0:
        return ""

    full_diff = diff_out.strip()
    return full_diff[:8000] + "\n\n... (diff truncated, showing first 8000 chars)" if len(full_diff) > 8000 else full_diff
