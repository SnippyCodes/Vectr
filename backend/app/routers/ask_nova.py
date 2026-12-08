import asyncio
import json
import os
import re
import time
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.services.ai_service import call_ai_engine
from app.utils.encryption import decrypt_pat
from app.utils.repo_analyzer import (
    WORKSPACES_DIR,
    analyze_and_cache_repo,
    evaluate_local_commits,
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
    x_aws_access_key: Optional[str] = Header(default=None),
    x_aws_secret_key: Optional[str] = Header(default=None),
    x_aws_region: Optional[str] = Header(default=None),
) -> dict:
    return {
        "provider": x_ai_provider,
        "api_key": x_ai_key,
        "model": x_ai_model,
        "aws_access_key": x_aws_access_key,
        "aws_secret_key": x_aws_secret_key,
        "aws_region": x_aws_region,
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


def _extract_json_from_text(text: str):
    for pattern in (r"```json\s*\n?(.*?)```", r"```\s*\n?(.*?)```"):
        match = re.search(pattern, text, re.DOTALL)
        if match:
            try:
                parsed = json.loads(_strip_json_fences(match.group(1)))
                if isinstance(parsed, dict):
                    return parsed, match.start(), match.end()
            except Exception:
                pass

    for match in re.finditer(r"\{", text):
        start = match.start()
        depth = 0
        for i in range(start, len(text)):
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
                if depth == 0:
                    candidate = text[start : i + 1]
                    if any(k in candidate for k in ('"pr_title"', '"pr_body"', '"finalized_approach"')):
                        try:
                            parsed = json.loads(candidate)
                            if isinstance(parsed, dict):
                                return parsed, start, i + 1
                        except Exception:
                            pass
                    break
    return None, -1, -1


routes = APIRouter(prefix="/nova", tags=["Bedrock AI Chat"])


@routes.post("/ask", response_model=schemas.AskNovaResponse)
async def ask_nova(
    request: schemas.AskNovaRequest,
    current_user: models.User = Depends(get_current_user),
    ai_creds: dict = Depends(get_ai_headers),
    db: Session = Depends(get_db),
):
    if os.getenv("USE_NOVA", "True").lower() == "false":
        return schemas.AskNovaResponse(reply="AI features are currently disabled in the backend configuration.")

    try:
        validated_repo = validate_repo_name(request.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    clean_email = current_user.email.strip().lower()
    issues_text = "".join(
        f"- Issue #{issue.number}: {issue.title} (Labels: {', '.join(issue.labels)})\n"
        for issue in request.issues_context
    ) or "No open issues currently available."

    cached = db.query(models.RepoAnalysis).filter(models.RepoAnalysis.repo_name == validated_repo).first()
    repo_analysis = f"\n\n--- REPOSITORY CONTEXT ---\n{cached.system_prompt_context}\n" if cached else ""

    local_evaluation = ""
    issue_details = ""
    if request.active_issue_number:
        local_evaluation = await evaluate_local_commits(validated_repo, request.active_issue_number, clean_email, db)
        progress = (
            db.query(models.ContributionProgress)
            .filter(
                func.lower(models.ContributionProgress.user_email) == clean_email,
                models.ContributionProgress.repo_name == validated_repo,
                models.ContributionProgress.issue_number == request.active_issue_number,
            )
            .first()
        )
        if progress:
            issue_details = "\n\n--- ISSUE CONTEXT ---\n"
            if progress.issue_summary:
                issue_details += f"Issue Summary/Description:\n{progress.issue_summary}\n\n"
            else:
                for issue in request.issues_context:
                    if issue.number == request.active_issue_number and issue.issue_body:
                        issue_details += f"Issue Description:\n{issue.issue_body}\n\n"
                        break
            if progress.final_approach:
                issue_details += f"Current Final Approach (can be refined):\n{progress.final_approach}\n\n"
            if progress.git_commands:
                issue_details += f"Git Commands Used:\n{progress.git_commands}\n\n"

    pr_details = ""
    if request.pr_context:
        pr_details = (
            f"\n\n--- CURRENT PULL REQUEST DRAFT ---\n"
            f"PR Title: {request.pr_context.pr_title}\n"
            f"PR Body:\n{request.pr_context.pr_body}\n"
            f"--- END PR DRAFT ---\n"
        )
        if request.pr_context.code_diff:
            pr_details += f"\n--- CODE CHANGES (fork branch vs main) ---\n{request.pr_context.code_diff}\n--- END CODE CHANGES ---\n"
        if request.pr_context.commits:
            pr_details += f"\n--- COMMIT HISTORY ---\n{request.pr_context.commits}\n--- END COMMIT HISTORY ---\n"

    if request.pr_context and request.active_issue_number:
        system_prompt = (
            f"You are Vectr Nova, an expert open source contribution assistant and PR reviewer.\n"
            f"The user is drafting a Pull Request for Issue #{request.active_issue_number} in '{validated_repo}'.\n\n"
            f"{repo_analysis}{issue_details}{pr_details}"
            f"Your goals:\n"
            f"1. Help the user review and improve their Pull Request title and body.\n"
            f"2. CRITICAL RULE: Whenever editing/creating/improving the PR, ALWAYS output a JSON block:\n"
            f'```json\n{{"pr_title": "The updated title here", "pr_body": "The updated body in markdown here"}}\n```\n'
            f"3. Always include BOTH pr_title and pr_body keys.\n"
            f"4. Be concise, friendly, and technical."
        )
    elif request.active_issue_number:
        system_prompt = (
            f"You are Vectr Nova, an expert open source contribution assistant.\n"
            f"The user is actively working on Issue #{request.active_issue_number} in '{validated_repo}'.\n\n"
            f"{repo_analysis}{issue_details}{local_evaluation}"
            f"Your goals:\n"
            f"1. Help refine their approach and point them to specific files.\n"
            f'2. When finalized, output ```json\n{{"finalized_approach": "Detailed step-by-step approach..."}}\n```\n'
            f"3. Be concise and technical."
        )
    else:
        system_prompt = (
            f"You are Vectr Nova, an expert AI Project Manager and open source mentor.\n"
            f"Open issues for '{validated_repo}':\n{issues_text}\n{repo_analysis}"
            f"Help select the best issue and focus on code and logic."
        )

    chat_messages = [{"role": msg.role, "content": msg.content} for msg in request.messages]

    try:
        max_tokens = 4000 if request.pr_context else 1000
        reply_text = call_ai_engine(
            messages=chat_messages,
            system_prompt=system_prompt,
            temperature=0.5,
            max_tokens=max_tokens,
            **ai_creds,
        )

        updated_appr = None
        updated_pr_data = None
        data, start_idx, end_idx = _extract_json_from_text(reply_text)
        if data:
            if "finalized_approach" in data:
                updated_appr = data["finalized_approach"]
                reply_text = (reply_text[:start_idx] + reply_text[end_idx:]).strip()
                if request.active_issue_number:
                    prog = (
                        db.query(models.ContributionProgress)
                        .filter(
                            func.lower(models.ContributionProgress.user_email) == clean_email,
                            models.ContributionProgress.repo_name == validated_repo,
                            models.ContributionProgress.issue_number == request.active_issue_number,
                        )
                        .first()
                    )
                    if prog:
                        prog.final_approach = updated_appr
                        db.commit()
            elif "pr_title" in data or "pr_body" in data:
                updated_pr_data = {k: data[k] for k in ("pr_title", "pr_body") if k in data}
                reply_text = (reply_text[:start_idx] + reply_text[end_idx:]).strip()
                if request.active_issue_number:
                    prog = (
                        db.query(models.ContributionProgress)
                        .filter(
                            func.lower(models.ContributionProgress.user_email) == clean_email,
                            models.ContributionProgress.repo_name == validated_repo,
                            models.ContributionProgress.issue_number == request.active_issue_number,
                        )
                        .first()
                    )
                    if prog:
                        if "pr_title" in updated_pr_data:
                            prog.pr_title = updated_pr_data["pr_title"]
                        if "pr_body" in updated_pr_data:
                            prog.pr_body = updated_pr_data["pr_body"]
                        db.commit()

        return schemas.AskNovaResponse(
            reply=reply_text.strip(),
            updated_approach=updated_appr,
            updated_pr=schemas.UpdatedPR(**updated_pr_data) if updated_pr_data else None,
        )
    except Exception as e:
        print(f"ask_nova failure: {e}")
        raise HTTPException(status_code=500, detail="AI invocation failed.")


@routes.post("/summarize", response_model=schemas.SummarizeIssueResponse)
async def summarize_issue(
    request: schemas.SummarizeIssueRequest,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(get_current_user),
    ai_creds: dict = Depends(get_ai_headers),
    db: Session = Depends(get_db),
):
    try:
        validated_repo = validate_repo_name(request.repo_name)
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
        f"4. Enter a commit message: `Fix #{request.issue_number}: <brief summary>`.\n"
        f"5. Click **Commit & Push** (checkmark button).\n\n"
        f"### Option B: Local Terminal Access\n"
        f"```bash\n"
        f"git clone https://github.com/{github_username}/{repo_short_name}.git\n"
        f"cd {repo_short_name}\n"
        f"git checkout -b fix/issue-{request.issue_number}\n"
        f"git add .\n"
        f'git commit -m "Fix #{request.issue_number}: description"\n'
        f"git push origin fix/issue-{request.issue_number}\n"
        f"```\n\n"
        f"### Evaluate with Vectr Nova\n"
        f"Hit **Refresh** on the Commits panel in Vectr to trigger AI verification!"
    )

    if os.getenv("USE_NOVA", "True").lower() == "false":
        return schemas.SummarizeIssueResponse(
            summary=request.issue_body or "No issue description provided.",
            approach="Set USE_NOVA=True in the backend environment to enable AI-powered approach suggestions.",
            testing_steps="Manually test your changes locally before submitting a PR.",
            commands=programmatic_commands,
        )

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

    discussion = "\n".join(request.comments) if request.comments else "No comments on this issue yet."
    system_prompt = (
        f'You are Vectr Nova. Analyze Issue #{request.issue_number} titled "{request.issue_title}" in \'{validated_repo}\'.\n'
        f"Issue Description:\n{request.issue_body}\n\nDiscussion/Comments:\n{discussion}\n\n"
        f'Output RAW JSON only (keys: "summary", "approach", "testing_steps").'
    )

    try:
        reply_text = call_ai_engine(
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
                models.ContributionProgress.issue_number == request.issue_number,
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
                    issue_number=request.issue_number,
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
        raise HTTPException(status_code=500, detail="Nova failed to format the response as JSON.")
    except Exception as e:
        print(f"summarize failure: {e}")
        raise HTTPException(status_code=500, detail="Failed to summarize issue.")


@routes.post("/testing-steps", response_model=schemas.FetchTestingStepsResponse)
async def fetch_testing_steps(
    request: schemas.FetchTestingStepsRequest,
    current_user: models.User = Depends(get_current_user),
    ai_creds: dict = Depends(get_ai_headers),
    db: Session = Depends(get_db),
):
    try:
        validated_repo = validate_repo_name(request.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    clean_email = current_user.email.strip().lower()
    key = f"{clean_email}_{validated_repo}_{request.issue_number}"
    now = time.time()
    last_req = nova_testing_steps_locks.get(key, 0)

    progress = (
        db.query(models.ContributionProgress)
        .filter(
            func.lower(models.ContributionProgress.user_email) == clean_email,
            models.ContributionProgress.repo_name == validated_repo,
            models.ContributionProgress.issue_number == request.issue_number,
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

    discussion = "\n".join(request.comments) if request.comments else "No comments on this issue yet."
    system_prompt = (
        f'You are Vectr Nova. Output RAW JSON with key "testing_steps" for Issue #{request.issue_number} '
        f'("{request.issue_title}") in {validated_repo}.\nDescription:\n{request.issue_body}\nDiscussion:\n{discussion}'
    )

    try:
        reply_text = call_ai_engine(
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
                    issue_number=request.issue_number,
                    test_results=testing_steps,
                )
            )
        db.commit()
        return schemas.FetchTestingStepsResponse(testing_steps=testing_steps)
    except Exception as e:
        print(f"Nova testing-steps error: {e}")
        nova_testing_steps_locks[key] = 0
        raise HTTPException(status_code=500, detail="Failed to generate testing steps.")


@routes.post("/commits", response_model=schemas.FetchCommitsResponse)
async def fetch_commits(
    request: schemas.FetchCommitsRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Checks the local workspace for the issue branch and returns commit log messages."""
    try:
        validated_repo = validate_repo_name(request.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if request.active_issue_number <= 0:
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
                models.ContributionProgress.issue_number == request.active_issue_number,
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
                            issue_number=request.active_issue_number,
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

    branch_name = validate_branch_name(f"fix/issue-{request.active_issue_number}")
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
