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


def compute_repo_opportunity(stars: int, open_issues: int):
    """
    Computes de-congestion opportunity score (0-100).
    Sweet spot: 300 - 8,000 stars (active maintainers, responsive, low overcrowding).
    """
    if 300 <= stars <= 8000:
        base_score, congestion, review_time = 94, "Low", "< 24 hours"
    elif 8000 < stars <= 25000:
        base_score, congestion, review_time = 78, "Moderate", "< 3 days"
    elif stars > 25000:
        base_score, congestion, review_time = 48, "Overcrowded", "> 2 weeks"
    elif stars >= 50:
        base_score, congestion, review_time = 72, "Low", "< 48 hours"
    else:
        base_score, congestion, review_time = 58, "Moderate", "< 5 days"

    if 5 <= open_issues <= 120:
        base_score = min(99, base_score + 5)
    elif open_issues > 400:
        base_score = max(35, base_score - 10)

    return base_score, congestion, review_time


def compute_issue_opportunity(labels: List[str], body: str):
    labels_lower = [l.lower() for l in labels]
    is_good_first = any(
        x in l for l in labels_lower for x in ["good first", "good-first", "beginner", "easy", "starter", "up-for-grabs", "help wanted"]
    )
    is_doc = any("doc" in l for l in labels_lower)

    if is_good_first:
        return "Beginner", "High (96%)"
    if is_doc:
        return "Beginner", "High (92%)"
    if any("bug" in l for l in labels_lower):
        return "Intermediate", "Moderate (80%)"
    difficulty = "Intermediate" if len(body or "") < 1200 else "Advanced"
    return difficulty, "Moderate (72%)"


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
            opp_score, congestion, review_time = compute_repo_opportunity(stars, open_issues)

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
                    estimated_review_time=review_time,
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
    """Fetch open issues for a selected Repository with difficulty and merge probability."""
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
            diff, merge_prob = compute_issue_opportunity(labels, body_text)
            is_unclaimed = issue.get("assignee") is None and not issue.get("assignees")

            issues.append(
                schemas.IssueItem(
                    number=issue["number"],
                    title=issue["title"],
                    state=issue["state"],
                    html_url=issue["html_url"],
                    body=body_text,
                    labels=labels,
                    difficulty=diff,
                    merge_probability=merge_prob,
                    is_unclaimed=is_unclaimed,
                )
            )

        return schemas.IssueListResponse(repo_name=f"{safe_org}/{safe_repo}", issues=issues)
