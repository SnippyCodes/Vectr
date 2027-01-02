import asyncio
import json
import os
import time
from typing import Optional

from fastapi import APIRouter, Request, BackgroundTasks, Depends, Header, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.limiter import limiter
from app.routers.billing import billing_enabled, consume_managed_quota, refund_managed_quota
from app.services.nova_agent import run_agent
from app.services.ai_service import AIError, call_ai_engine, list_available_models
from app.utils.encryption import decrypt_pat
from app.utils.repo_analyzer import (
    WORKSPACES_DIR,
    analyze_and_cache_repo,
    git_auth_env,
    run_cmd_async,
    safe_workspace_path,
    validate_branch_name,
    validate_repo_name,
    validate_slug,
)
from app.utils.security import get_current_user
from database import SessionLocal, get_db

nova_testing_steps_locks = {}


def get_ai_headers(
    x_ai_provider: Optional[str] = Header(default=None),
    x_ai_key: Optional[str] = Header(default=None),
    x_ai_model: Optional[str] = Header(default=None),
) -> dict:
    return {
        "provider": x_ai_provider,
        "api_key": x_ai_key,
        "model": x_ai_model,
    }


def _strip_json_fences(raw_text: str) -> str:
    text = raw_text.strip()
    if text.startswith("```"):
        nl = text.find("\n")
        if nl != -1:
            text = text[nl + 1 :]
        if text.rstrip().endswith("```"):
            text = text.rstrip()[:-3].rstrip()
    return text


def _consume_ai_credit(db: Session, user_email: str, ai_creds: dict) -> bool:
    """Charge one managed run unless the caller brings a key. Returns whether a run was charged."""
    if not billing_enabled() or (ai_creds.get("api_key") or "").strip():
        return False
    allowed, err_code = consume_managed_quota(db, user_email)
    if not allowed:
        raise HTTPException(status_code=402 if err_code == "plan_required" else 429, detail={"ai_error": err_code})
    return True


def _refund_ai_credit(user_email: str) -> None:
    with SessionLocal() as refund_db:
        refund_managed_quota(refund_db, user_email)


routes = APIRouter(prefix="/nova", tags=["Nova"])


@routes.get("/models")
@limiter.limit("30/minute")
def get_live_models(
    request: Request,
    current_user: models.User = Depends(get_current_user),
    ai_creds: dict = Depends(get_ai_headers),
):
    provider = (ai_creds.get("provider") or "").strip().lower()
    api_key = (ai_creds.get("api_key") or "").strip()
    try:
        items = list_available_models(provider, api_key)
    except AIError as exc:
        code = str(exc)
        status = {
            "invalid_request": 400,
            "missing_key": 400,
            "invalid_key": 401,
            "access_denied": 403,
            "rate_limited": 429,
            "timeout": 504,
        }.get(code, 502)
        raise HTTPException(status_code=status, detail={"ai_error": code}) from exc
    return {"provider": provider or os.getenv("AI_PROVIDER", "groq"), "models": items}


@routes.post("/ask", response_model=schemas.AskNovaResponse)
@limiter.limit("20/minute")
async def ask_nova(
    request: Request,
    payload: schemas.AskNovaRequest,
    current_user: models.User = Depends(get_current_user),
    ai_creds: dict = Depends(get_ai_headers),
    db: Session = Depends(get_db),
):
    if os.getenv("USE_NOVA", "True").lower() == "false":
        raise HTTPException(status_code=503, detail={"ai_error": "disabled"})
    try:
        repo = validate_repo_name(payload.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    cached = db.query(models.RepoAnalysis.system_prompt_context).filter_by(repo_name=repo).first()
    progress = None
    if payload.active_issue_number:
        progress = db.query(
            models.ContributionProgress.issue_summary, models.ContributionProgress.final_approach,
            models.ContributionProgress.test_results,
        ).filter(
            func.lower(models.ContributionProgress.user_email) == current_user.email.strip().lower(),
            models.ContributionProgress.repo_name == repo,
            models.ContributionProgress.issue_number == payload.active_issue_number,
        ).first()
    user_email = current_user.email
    consumed_managed_credit = _consume_ai_credit(db, user_email, ai_creds)

    # Release the pooled connection before waiting for inference.
    db.close()
    try:
        return await run_agent(payload, repo, progress, cached[0] if cached else None, ai_creds)
    except AIError as exc:
        if consumed_managed_credit:
            _refund_ai_credit(user_email)
        code = str(exc)
        status = {"busy": 503, "timeout": 504, "invalid_request": 400}.get(code, 502)
        raise HTTPException(status_code=status, detail={"ai_error": code}) from exc


@routes.post("/summarize", response_model=schemas.SummarizeIssueResponse)
@limiter.limit("20/minute")
async def summarize_issue(
    request: Request,
    payload: schemas.SummarizeIssueRequest,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(get_current_user),
    ai_creds: dict = Depends(get_ai_headers),
    db: Session = Depends(get_db),
):
    try:
        validated_repo = validate_repo_name(payload.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    clean_email = current_user.email.strip().lower()
    repo_short_name = validated_repo.split("/", 1)[1]
    github_username = "your-username"

    if current_user.github_pat:
        try:
            decrypted_pat = decrypt_pat(current_user.github_pat)
            async with httpx.AsyncClient(timeout=10.0) as client:
                res = await client.get(
                    "https://api.github.com/user",
                    headers={"Authorization": f"Bearer {decrypted_pat}", "User-Agent": "Vectr-App"},
                )
                if res.status_code == 200:
                    github_username = res.json().get("login", "your-username")
        except Exception as e:
            print(f"Error fetching github username for fork instructions: {e}")

    programmatic_commands = (
        f"## Working in vscode.dev (Web Editor)\n\n"
        f"> **Note:** `vscode.dev` runs entirely in your browser without a terminal.\n\n"
        f"### Option A: Edit & Commit in Browser (No Terminal Required)\n"
        f"1. Open the target files from the Explorer on the left.\n"
        f"2. Make your code changes.\n"
        f"3. Click the **Source Control (Git) icon** on the left sidebar (`Ctrl+Shift+G`).\n"
        f"4. Enter a commit message: `Fix #{payload.issue_number}: <brief summary>`.\n"
        f"5. Click **Commit & Push** (checkmark button).\n\n"
        f"### Option B: Local Terminal Access\n"
        f"```bash\n"
        f"git clone https://github.com/{github_username}/{repo_short_name}.git\n"
        f"cd {repo_short_name}\n"
        f"git checkout -b fix/issue-{payload.issue_number}\n"
        f"git add .\n"
        f'git commit -m "Fix #{payload.issue_number}: description"\n'
        f"git push origin fix/issue-{payload.issue_number}\n"
        f"```\n\n"
        f"### Evaluate with Vectr Nova\n"
        f"Hit **Refresh** on the Commits panel in Vectr to trigger AI verification!"
    )

    if os.getenv("USE_NOVA", "True").lower() == "false":
        return schemas.SummarizeIssueResponse(
            summary=payload.issue_body or "No issue description provided.",
            approach="Set USE_NOVA=True in the backend environment to enable AI-powered approach suggestions.",
            testing_steps="Manually test your changes locally before submitting a PR.",
            commands=programmatic_commands,
        )

    consumed_managed_credit = _consume_ai_credit(db, clean_email, ai_creds)

    def run_analysis_in_background(repo_name_arg: str):
        db_bg = None
        try:
            db_bg = SessionLocal()
            asyncio.run(analyze_and_cache_repo(repo_name_arg, db_bg))
        except Exception as e:
            print(f"Failed to analyze repo in background summarize step: {e}")
        finally:
            if db_bg is not None:
                db_bg.close()

    background_tasks.add_task(run_analysis_in_background, validated_repo)

    discussion = "\n".join(payload.comments) if payload.comments else "No comments on this issue yet."
    system_prompt = (
        f'You are Vectr Nova. Analyze Issue #{payload.issue_number} titled "{payload.issue_title}" in \'{validated_repo}\'.\n'
        f"Issue Description:\n{payload.issue_body}\n\nDiscussion/Comments:\n{discussion}\n\n"
        f'Output RAW JSON only (keys: "summary", "approach", "testing_steps").'
    )

    try:
        reply_text = await asyncio.to_thread(call_ai_engine,
            messages=[{"role": "user", "content": "Please provide the summary JSON."}],
            system_prompt=system_prompt,
            temperature=0.2,
            max_tokens=1000,
            **ai_creds,
        )
        parsed_json = json.loads(_strip_json_fences(reply_text))
        testing_steps_text = parsed_json.get("testing_steps", "Testing steps not generated.")

        progress = (
            db.query(models.ContributionProgress)
            .filter(
                func.lower(models.ContributionProgress.user_email) == clean_email,
                models.ContributionProgress.repo_name == validated_repo,
                models.ContributionProgress.issue_number == payload.issue_number,
            )
            .first()
        )
        if progress:
            progress.test_results = testing_steps_text
        else:
            db.add(
                models.ContributionProgress(
                    user_email=clean_email,
                    repo_name=validated_repo,
                    issue_number=payload.issue_number,
                    test_results=testing_steps_text,
                )
            )
        db.commit()

        return schemas.SummarizeIssueResponse(
            summary=parsed_json.get("summary", "Summary not generated."),
            approach=parsed_json.get("approach", "Approach not generated."),
            testing_steps=testing_steps_text,
            commands=programmatic_commands,
        )
    except json.JSONDecodeError:
        if consumed_managed_credit:
            _refund_ai_credit(clean_email)
        raise HTTPException(status_code=500, detail="Nova failed to format the response as JSON.")
    except AIError as exc:
        if consumed_managed_credit:
            _refund_ai_credit(clean_email)
        raise HTTPException(status_code=502, detail={"ai_error": str(exc)}) from exc
    except Exception:
        if consumed_managed_credit:
            _refund_ai_credit(clean_email)
        raise HTTPException(status_code=500, detail="Failed to summarize issue.")


@routes.post("/testing-steps", response_model=schemas.FetchTestingStepsResponse)
@limiter.limit("20/minute")
async def fetch_testing_steps(
    request: Request,
    payload: schemas.FetchTestingStepsRequest,
    current_user: models.User = Depends(get_current_user),
    ai_creds: dict = Depends(get_ai_headers),
    db: Session = Depends(get_db),
):
    try:
        validated_repo = validate_repo_name(payload.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    clean_email = current_user.email.strip().lower()
    key = f"{clean_email}_{validated_repo}_{payload.issue_number}"
    now = time.time()
    last_req = nova_testing_steps_locks.get(key, 0)

    progress = (
        db.query(models.ContributionProgress)
        .filter(
            func.lower(models.ContributionProgress.user_email) == clean_email,
            models.ContributionProgress.repo_name == validated_repo,
            models.ContributionProgress.issue_number == payload.issue_number,
        )
        .first()
    )

    if now - last_req < 15:
        await asyncio.sleep(2)
        return schemas.FetchTestingStepsResponse(
            testing_steps=progress.test_results if (progress and progress.test_results) else "Nova is busy, check after a moment."
        )

    nova_testing_steps_locks[key] = now

    valid_test_results = (
        progress
        and progress.test_results
        and "Nova is busy" not in progress.test_results
        and "Manually test" not in progress.test_results
        and "No testing steps provided" not in progress.test_results
    )
    if valid_test_results:
        return schemas.FetchTestingStepsResponse(testing_steps=progress.test_results)

    if os.getenv("USE_NOVA", "True").lower() == "false":
        st = "Manually test your changes locally before submitting a PR."
        if progress:
            progress.test_results = st
            db.commit()
        return schemas.FetchTestingStepsResponse(testing_steps=st)

    try:
        consumed_managed_credit = _consume_ai_credit(db, clean_email, ai_creds)
    except HTTPException:
        nova_testing_steps_locks[key] = 0
        raise

    discussion = "\n".join(payload.comments) if payload.comments else "No comments on this issue yet."
    system_prompt = (
        f'You are Vectr Nova. Output RAW JSON with key "testing_steps" for Issue #{payload.issue_number} '
        f'("{payload.issue_title}") in {validated_repo}.\nDescription:\n{payload.issue_body}\nDiscussion:\n{discussion}'
    )

    try:
        reply_text = await asyncio.to_thread(call_ai_engine,
            messages=[{"role": "user", "content": "Please provide the testing steps JSON."}],
            system_prompt=system_prompt,
            temperature=0.2,
            max_tokens=1000,
            **ai_creds,
        )
        testing_steps = json.loads(_strip_json_fences(reply_text)).get("testing_steps", "Testing steps not generated.")

        if progress:
            progress.test_results = testing_steps
        else:
            db.add(
                models.ContributionProgress(
                    user_email=clean_email,
                    repo_name=validated_repo,
                    issue_number=payload.issue_number,
                    test_results=testing_steps,
                )
            )
        db.commit()
        return schemas.FetchTestingStepsResponse(testing_steps=testing_steps)
    except AIError as exc:
        nova_testing_steps_locks[key] = 0
        if consumed_managed_credit:
            _refund_ai_credit(clean_email)
        raise HTTPException(status_code=502, detail={"ai_error": str(exc)}) from exc
    except Exception:
        nova_testing_steps_locks[key] = 0
        if consumed_managed_credit:
            _refund_ai_credit(clean_email)
        raise HTTPException(status_code=500, detail="Failed to generate testing steps.")


@routes.post("/commits", response_model=schemas.FetchCommitsResponse)
@limiter.limit("20/minute")
async def fetch_commits(
    request: Request,
    payload: schemas.FetchCommitsRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Checks the local workspace for the issue branch and returns commit log messages."""
    try:
        validated_repo = validate_repo_name(payload.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if payload.active_issue_number <= 0:
        raise HTTPException(status_code=400, detail="Invalid issue number")

    if not current_user.github_pat:
        return schemas.FetchCommitsResponse(commits=["Setup incomplete: Unable to verify GitHub PAT. Please update your Settings."])

    try:
        pat = decrypt_pat(current_user.github_pat)
    except ValueError:
        return schemas.FetchCommitsResponse(commits=["Setup incomplete: Stored GitHub PAT is invalid. Please update your Settings."])

    github_username = None
    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            res = await client.get(
                "https://api.github.com/user",
                headers={"Authorization": f"Bearer {pat}", "User-Agent": "Vectr-App"},
            )
            if res.status_code == 200:
                github_username = validate_slug(res.json().get("login", ""), "GitHub username")
        except Exception as e:
            print(f"Error verifying GitHub user for commits: {e}")

        if not github_username:
            return schemas.FetchCommitsResponse(commits=["Setup incomplete: Unable to verify GitHub PAT. Please update your Settings."])

        repo_short_name = validated_repo.split("/", 1)[1]
        fork_vscode_url = f"https://vscode.dev/github/{github_username}/{repo_short_name}"
        clean_email = current_user.email.strip().lower()

        progress = (
            db.query(models.ContributionProgress)
            .filter(
                func.lower(models.ContributionProgress.user_email) == clean_email,
                models.ContributionProgress.repo_name == validated_repo,
                models.ContributionProgress.issue_number == payload.active_issue_number,
            )
            .first()
        )

        if progress and progress.fork_status == "available":
            fork_exists = True
        else:
            try:
                fork_check = await client.get(
                    f"https://api.github.com/repos/{github_username}/{repo_short_name}",
                    headers={"Authorization": f"Bearer {pat}", "User-Agent": "Vectr-App"},
                )
                fork_exists = fork_check.status_code == 200
            except Exception:
                fork_exists = False

            if fork_exists:
                if progress:
                    progress.fork_status = "available"
                    progress.fork_vscode_url = fork_vscode_url
                else:
                    db.add(
                        models.ContributionProgress(
                            user_email=clean_email,
                            repo_name=validated_repo,
                            issue_number=payload.active_issue_number,
                            fork_status="available",
                            fork_vscode_url=fork_vscode_url,
                        )
                    )
                db.commit()

    if not fork_exists:
        return schemas.FetchCommitsResponse(commits=[], fork_detected=False, fork_vscode_url=None)

    os.makedirs(WORKSPACES_DIR, exist_ok=True)
    repo_dir = safe_workspace_path(f"{github_username}_{repo_short_name}")
    env = git_auth_env(pat)

    if not os.path.exists(repo_dir):
        clone_url = f"https://github.com/{github_username}/{repo_short_name}.git"
        code, _, _ = await run_cmd_async(
            ["git", "clone", clone_url, os.path.basename(repo_dir)],
            cwd=WORKSPACES_DIR,
            env=env,
        )
        if code != 0:
            return schemas.FetchCommitsResponse(commits=[], fork_detected=True, fork_vscode_url=fork_vscode_url)

    branch_name = validate_branch_name(f"fix/issue-{payload.active_issue_number}")
    await run_cmd_async(["git", "fetch", "--all", "--prune"], cwd=repo_dir, env=env)

    code, remote_branches, _ = await run_cmd_async(["git", "branch", "-r"], cwd=repo_dir)
    if f"origin/{branch_name}" not in remote_branches:
        return schemas.FetchCommitsResponse(commits=[], fork_detected=True, fork_vscode_url=fork_vscode_url)

    code, def_branch_out, _ = await run_cmd_async(["git", "symbolic-ref", "refs/remotes/origin/HEAD"], cwd=repo_dir)
    default_branch = "main" if code != 0 else validate_branch_name(def_branch_out.strip().split("/")[-1])

    code, log_out, _ = await run_cmd_async(
        ["git", "log", f"origin/{default_branch}..origin/{branch_name}", "--oneline"],
        cwd=repo_dir,
    )
    commits = [line.strip() for line in log_out.strip().split("\n") if line.strip()] if log_out.strip() else []

    return schemas.FetchCommitsResponse(
        commits=commits,
        fork_detected=True,
        fork_vscode_url=fork_vscode_url,
    )
