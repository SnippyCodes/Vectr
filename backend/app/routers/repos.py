from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.limiter import limiter
from app.utils.encryption import decrypt_pat
from app.utils.repo_analyzer import validate_slug
from app.utils.security import get_current_user
from database import get_db

routes = APIRouter(prefix="/repos", tags=["Repository & Issues"])


def get_github_token(user: models.User) -> str:
    if not user.github_pat:
        raise HTTPException(status_code=400, detail="User's Github PAT is missing")
    try:
        return decrypt_pat(user.github_pat)
    except ValueError:
        raise HTTPException(status_code=400, detail="Stored GitHub PAT is invalid. Please re-enter it in Settings.")


def get_github_headers(token: str) -> dict:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github.v3+json",
        "User-Agent": "Vectr-OpenSource-App",
    }


def compute_repo_opportunity(stars: int, open_issues: int) -> tuple[int, str]:
    """Estimate (0-100) how crowded a repository is for a new contributor.

    This uses only star and open-issue counts. It does not measure review speed.
    """
    if 300 <= stars <= 8000:
        base_score, congestion = 94, "Low"
    elif 8000 < stars <= 25000:
        base_score, congestion = 78, "Moderate"
    elif stars > 25000:
        base_score, congestion = 48, "Overcrowded"
    elif stars >= 50:
        base_score, congestion = 72, "Low"
    else:
        base_score, congestion = 58, "Moderate"

    if 5 <= open_issues <= 120:
        base_score = min(99, base_score + 5)
    elif open_issues > 400:
        base_score = max(35, base_score - 10)

    return base_score, congestion


def compute_issue_difficulty(labels: List[str], body: str) -> str:
    labels_lower = [l.lower() for l in labels]
    is_good_first = any(
        x in l for l in labels_lower for x in ["good first", "good-first", "beginner", "easy", "starter", "up-for-grabs", "help wanted"]
    )
    is_doc = any("doc" in l for l in labels_lower)

    if is_good_first or is_doc:
        return "Beginner"
    if any("bug" in l for l in labels_lower) or len(body or "") < 1200:
        return "Intermediate"
    return "Advanced"


@routes.get("/sponsored", response_model=List[schemas.SponsoredRepoItem])
def list_sponsored_repos(db: Session = Depends(get_db)):
    """Public list of active, unexpired, unhidden sponsored repository slots (max 3)."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    rows = (
        db.query(models.SponsoredRepoSlot)
        .filter(
            models.SponsoredRepoSlot.status == "active",
            models.SponsoredRepoSlot.expires_at > now,
            models.SponsoredRepoSlot.is_hidden.is_(False),
        )
        .order_by(models.SponsoredRepoSlot.id.desc())
        .limit(3)
        .all()
    )
    return [
        schemas.SponsoredRepoItem(
            id=r.id,
            repo_name=r.repo_name,
            tagline=r.tagline,
            expires_at=r.expires_at.isoformat(),
            is_hidden=False,
        )
        for r in rows
    ]


@routes.get("/{org_name}", response_model=schemas.RepoListResponse)
@limiter.limit("60/minute")
async def get_org_repos(
    request: Request,
    org_name: str,
    language: Optional[str] = Query(None, description="Filter repos by language"),
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Fetch repositories for a selected Organization with Opportunity & Congestion scoring."""
    try:
        safe_org = validate_slug(org_name, "organization name")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    token = get_github_token(current_user)
    headers = get_github_headers(token)

    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.get(f"https://api.github.com/orgs/{safe_org}/repos?sort=updated&per_page=30", headers=headers)
        if res.status_code == 404:
            res = await client.get(f"https://api.github.com/users/{safe_org}/repos?sort=updated&per_page=30", headers=headers)

        if res.status_code == 401:
            raise HTTPException(status_code=401, detail="Invalid GitHub PAT token.")
        if res.status_code != 200:
            raise HTTPException(status_code=res.status_code, detail="Failed to fetch repos from GitHub.")

        repos = []
        for repo in res.json():
            if language:
                search_language = "HTML" if language == "HTML/CSS" else language
                repo_language = repo.get("language")
                if repo_language and repo_language.lower() != search_language.lower():
                    continue

            stars = repo.get("stargazers_count", 0)
            open_issues = repo.get("open_issues_count", 0)
            opp_score, congestion = compute_repo_opportunity(stars, open_issues)

            repos.append(
                schemas.RepoItem(
                    name=repo["name"],
                    full_name=repo["full_name"],
                    description=repo.get("description"),
                    language=repo.get("language"),
                    open_issues_count=open_issues,
                    stars=stars,
                    opportunity_score=opp_score,
                    congestion_level=congestion,
                )
            )

        repos.sort(key=lambda r: r.opportunity_score, reverse=True)
        return schemas.RepoListResponse(org_name=safe_org, repos=repos)


@routes.get("/{org_name}/{repo_name}/issues", response_model=schemas.IssueListResponse)
@limiter.limit("60/minute")
async def get_repo_issues(
    request: Request,
    org_name: str,
    repo_name: str,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Fetch open issues for a selected Repository with estimated difficulty."""
    try:
        safe_org = validate_slug(org_name, "organization name")
        safe_repo = validate_slug(repo_name, "repository name")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    token = get_github_token(current_user)
    headers = get_github_headers(token)

    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.get(
            f"https://api.github.com/repos/{safe_org}/{safe_repo}/issues?state=open&per_page=30&sort=updated",
            headers=headers,
        )

        if res.status_code == 401:
            raise HTTPException(status_code=401, detail="Invalid GitHub PAT token.")
        if res.status_code != 200:
            raise HTTPException(status_code=res.status_code, detail="Failed to fetch issues from GitHub.")

        issues = []
        for issue in res.json():
            if "pull_request" in issue:
                continue

            labels = [label["name"] for label in issue.get("labels", [])]
            body_text = issue.get("body", "") or ""
            is_unclaimed = issue.get("assignee") is None and not issue.get("assignees")

            issues.append(
                schemas.IssueItem(
                    number=issue["number"],
                    title=issue["title"],
                    state=issue["state"],
                    html_url=issue["html_url"],
                    body=body_text,
                    labels=labels,
                    difficulty=compute_issue_difficulty(labels, body_text),
                    is_unclaimed=is_unclaimed,
                )
            )

        return schemas.IssueListResponse(repo_name=f"{safe_org}/{safe_repo}", issues=issues)


@routes.get("/{org_name}/{repo_name}/issues/{issue_number}", response_model=schemas.IssueItem)
@limiter.limit("60/minute")
async def get_issue(
    request: Request,
    org_name: str,
    repo_name: str,
    issue_number: int,
    current_user: models.User = Depends(get_current_user),
):
    """Fetch one issue, so a shared or reopened studio link has its title and body."""
    try:
        full_name = f"{validate_slug(org_name, 'organization name')}/{validate_slug(repo_name, 'repository name')}"
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    headers = get_github_headers(get_github_token(current_user))
    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            res = await client.get(f"https://api.github.com/repos/{full_name}/issues/{issue_number}", headers=headers)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=504, detail="Timed out reaching GitHub.") from exc
    if res.status_code != 200:
        raise HTTPException(status_code=404 if res.status_code in (404, 410) else 502, detail="Could not load this issue from GitHub.")
    issue = res.json()
    labels = [label["name"] for label in issue.get("labels", [])]
    body = issue.get("body") or ""
    return schemas.IssueItem(
        number=issue["number"],
        title=issue["title"],
        state=issue["state"],
        html_url=issue["html_url"],
        body=body,
        labels=labels,
        difficulty=compute_issue_difficulty(labels, body),
        is_unclaimed=not issue.get("assignees"),
    )


@routes.get("/{org_name}/{repo_name}/guidelines", response_model=schemas.RepoGuidelines)
@limiter.limit("60/minute")
async def get_repo_guidelines(
    request: Request,
    org_name: str,
    repo_name: str,
    current_user: models.User = Depends(get_current_user),
):
    """Return the project's own contribution rules and pull request template."""
    try:
        full_name = f"{validate_slug(org_name, 'organization name')}/{validate_slug(repo_name, 'repository name')}"
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    headers = get_github_headers(get_github_token(current_user))
    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            res = await client.get(f"https://api.github.com/repos/{full_name}/community/profile", headers=headers)
            if res.status_code != 200:
                raise HTTPException(status_code=502, detail="Could not load contribution guidelines from GitHub.")
            files = res.json().get("files") or {}
            template_file = files.get("pull_request_template") or {}
            template = None
            if str(template_file.get("url") or "").startswith("https://api.github.com/repos/"):
                raw = await client.get(template_file["url"], headers={**headers, "Accept": "application/vnd.github.raw+json"})
                if raw.status_code == 200:
                    template = raw.text[:20000]
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=504, detail="Timed out reaching GitHub.") from exc

    return schemas.RepoGuidelines(
        contributing_url=(files.get("contributing") or {}).get("html_url"),
        code_of_conduct_url=(files.get("code_of_conduct_file") or files.get("code_of_conduct") or {}).get("html_url"),
        pr_template_url=template_file.get("html_url"),
        pr_template=template,
    )
