import os
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.utils.encryption import decrypt_pat
from app.utils.repo_analyzer import (
    get_local_diff_patch,
    get_local_diff_stat,
    git_auth_env,
    run_cmd_async,
    safe_workspace_path,
    validate_branch_name,
    validate_repo_name,
    validate_slug,
)
from app.utils.security import get_current_user
from database import get_db

routes = APIRouter(prefix="/contribution", tags=["Contribution Flow"])

POPULAR_ORGS = ["facebook", "vercel", "microsoft", "google", "freeCodeCamp"]
SUPPORTED_LANGUAGES = [
    "Python", "JavaScript", "TypeScript", "Java", "C++", "C#", "Go", "Rust",
    "HTML/CSS", "Ruby", "Swift", "Kotlin", "PHP", "Dart", "Scala", "Shell",
    "Objective-C", "R", "Lua", "Perl", "Haskell", "Elixir", "Clojure",
    "Groovy", "MATLAB", "Assembly", "Vue", "React", "Svelte", "Angular",
    "SQL", "NoSQL", "Solidity", "WebAssembly",
]


@routes.get("/start", response_model=schemas.StartContributionResponse)
async def start_contribution(
    language: Optional[str] = Query(None, description="Optional. If provided, filters orgs by this language."),
    search_query: Optional[str] = Query(None, description="Optional. Search for specific GitHub Orgs"),
    current_user: models.User = Depends(get_current_user),
):
    if not language and not search_query:
        return schemas.StartContributionResponse(
            next_step="SELECT_LANGUAGE",
            languages=SUPPORTED_LANGUAGES,
        )

    if not current_user.github_pat:
        raise HTTPException(status_code=400, detail="User's Github PAT is missing")

    try:
        pat = decrypt_pat(current_user.github_pat)
    except ValueError:
        raise HTTPException(status_code=400, detail="Stored GitHub PAT is invalid. Please re-enter it in Settings.")

    headers = {
        "Authorization": f"Bearer {pat}",
        "Accept": "application/vnd.github.v3+json",
    }
    organizations = []

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if search_query:
                res = await client.get(
                    "https://api.github.com/search/users",
                    headers=headers,
                    params={"q": f"{search_query} type:org", "per_page": 10},
                )
                res.raise_for_status()
                for item in res.json().get("items", []):
                    organizations.append(
                        schemas.OrganizationItem(
                            name=item["login"],
                            description=None,
                            avatar_url=item["avatar_url"],
                            url=item["html_url"],
                            language=None,
                        )
                    )
            elif language:
                search_language = "HTML" if language == "HTML/CSS" else language
                res = await client.get(
                    "https://api.github.com/search/repositories",
                    headers=headers,
                    params={"q": f"language:{search_language}", "sort": "stars", "order": "desc", "per_page": 50},
                )
                res.raise_for_status()
                seen_orgs = set()
                for item in res.json().get("items", []):
                    org_name = item["owner"]["login"]
                    if item["owner"]["type"] == "Organization" and org_name not in seen_orgs:
                        seen_orgs.add(org_name)
                        organizations.append(
                            schemas.OrganizationItem(
                                name=org_name,
                                description=item["owner"].get("description"),
                                avatar_url=item["owner"]["avatar_url"],
                                url=item["owner"]["html_url"],
                                language=language,
                            )
                        )
                        if len(organizations) >= 100:
                            break
            else:
                for org_name in POPULAR_ORGS:
                    res = await client.get(f"https://api.github.com/users/{org_name}", headers=headers)
                    if res.status_code == 200:
                        data = res.json()
                        organizations.append(
                            schemas.OrganizationItem(
                                name=data["login"],
                                description=data.get("description", "A popular Open Source Organization."),
                                avatar_url=data.get("avatar_url"),
                                url=data.get("html_url"),
                                language=None,
                            )
                        )

        return schemas.StartContributionResponse(next_step="SELECT_ORG", organizations=organizations)

    except httpx.HTTPStatusError as e:
        if e.response.status_code == 401:
            raise HTTPException(status_code=400, detail="Invalid GitHub PAT token. Please update it in Settings.")
        raise HTTPException(status_code=e.response.status_code, detail="Failed to fetch data from GitHub.")
    except Exception:
        raise HTTPException(status_code=500, detail="Error fetching organizations.")


@routes.post("/submit-pr")
async def submit_pr(
    req: schemas.SubmitPRRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user.github_pat:
        raise HTTPException(status_code=400, detail="GitHub PAT missing")
    if req.issue_number <= 0:
        raise HTTPException(status_code=400, detail="Invalid issue number")

    try:
        validated_repo = validate_repo_name(req.repo_name)
        decrypted_pat = decrypt_pat(current_user.github_pat)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    headers = {
        "Authorization": f"Bearer {decrypted_pat}",
        "Accept": "application/vnd.github.v3+json",
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        user_res = await client.get("https://api.github.com/user", headers=headers)
        if user_res.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid GitHub PAT token.")
        github_username = validate_slug(user_res.json().get("login", ""), "GitHub username")

        repo_short_name = validated_repo.split("/", 1)[1]
        repo_dir = safe_workspace_path(f"{github_username}_{repo_short_name}")
        if not os.path.exists(repo_dir):
            raise HTTPException(status_code=404, detail="Local repository workspace not found")

        branch_name = validate_branch_name(f"fix/issue-{req.issue_number}")
        code, _, err = await run_cmd_async(
            ["git", "push", "origin", branch_name],
            cwd=repo_dir,
            env=git_auth_env(decrypted_pat),
        )
        if code != 0:
            raise HTTPException(status_code=500, detail="Failed to push branch to GitHub.")

        code, def_branch_out, _ = await run_cmd_async(["git", "symbolic-ref", "refs/remotes/upstream/HEAD"], cwd=repo_dir)
        default_branch = "main"
        if code == 0:
            default_branch = validate_branch_name(def_branch_out.strip().split("/")[-1])
        else:
            code, def_branch_out, _ = await run_cmd_async(["git", "symbolic-ref", "refs/remotes/origin/HEAD"], cwd=repo_dir)
            if code == 0:
                default_branch = validate_branch_name(def_branch_out.strip().split("/")[-1])

        pr_payload = {
            "title": req.title,
            "body": req.body,
            "head": f"{github_username}:{branch_name}",
            "base": default_branch,
        }
        pr_res = await client.post(
            f"https://api.github.com/repos/{validated_repo}/pulls",
            headers=headers,
            json=pr_payload,
        )
        if pr_res.status_code not in (201, 422):
            raise HTTPException(status_code=pr_res.status_code, detail="Failed to create pull request on GitHub.")

    clean_email = current_user.email.strip().lower()
    contrib = (
        db.query(models.Contributions)
        .filter(
            func.lower(models.Contributions.user_email) == clean_email,
            models.Contributions.repo_name == validated_repo,
            models.Contributions.issue_number == req.issue_number,
        )
        .first()
    )

    if contrib:
        contrib.status = "Submitted"
        contrib.pr_sent = True
    else:
        db.add(
            models.Contributions(
                user_email=clean_email,
                repo_name=validated_repo,
                issue_number=req.issue_number,
                issue_title=req.title or f"Issue #{req.issue_number}",
                language="Unknown",
                status="Submitted",
                pr_sent=True,
            )
        )

    db.commit()
    return {
        "detail": "PR submitted successfully",
        "html_url": pr_res.json().get("html_url") if pr_res.status_code == 201 else None,
    }


@routes.get("/draft-pr-diff")
async def get_draft_pr_diff(
    repo_name: str = Query(...),
    issue_number: int = Query(...),
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        validated_repo = validate_repo_name(repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    diff_stat = await get_local_diff_stat(validated_repo, issue_number, current_user.email, db)
    diff_patch = await get_local_diff_patch(validated_repo, issue_number, current_user.email, db)
    return {"diff_stat": diff_stat, "diff_patch": diff_patch}
