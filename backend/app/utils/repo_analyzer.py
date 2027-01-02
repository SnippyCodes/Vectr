import asyncio
import os
import re
import stat
import subprocess
from typing import Dict, List, Optional, Tuple

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import models

WORKSPACES_DIR = os.path.realpath(
    os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "workspaces")
)

_SLUG_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")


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


def safe_workspace_path(folder_name: str) -> str:
    safe_name = validate_slug(folder_name, "workspace directory")
    target = os.path.join(WORKSPACES_DIR, safe_name)
    if os.path.realpath(target) != target:
        raise ValueError("Invalid workspace path")
    return target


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
