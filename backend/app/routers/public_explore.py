import os
import time
from typing import Dict, Tuple

import httpx
from fastapi import APIRouter, HTTPException, Request

import app.schemas as schemas
from app.limiter import limiter
from app.routers.repos import compute_issue_opportunity, compute_repo_opportunity
from app.utils.repo_analyzer import validate_slug

routes = APIRouter(prefix="/public", tags=["Public Exploration"])

_CACHE_TTL_SECONDS = 900  # 15 minutes
_MAX_CACHE_ENTRIES = 200
_PREVIEW_CACHE: Dict[str, Tuple[float, schemas.PublicRepoPreviewResponse]] = {}

_FEATURED_REPOS = [
    {
        "full_name": "tiangolo/fastapi",
        "language": "Python",
        "tagline": "Modern Python web framework with active docs & typing starter issues",
    },
    {
        "full_name": "pallets/flask",
        "language": "Python",
        "tagline": "Lightweight WSGI web framework with concise, well-tested codebase",
    },
    {
        "full_name": "vitejs/vite",
        "language": "TypeScript",
        "tagline": "Next-generation frontend tooling with clean plugin & docs issues",
    },
    {
        "full_name": "vercel/next.js",
        "language": "TypeScript",
        "tagline": "React framework with curated good-first-issue backlog",
    },
]


def _get_cached_preview(key: str) -> schemas.PublicRepoPreviewResponse | None:
    entry = _PREVIEW_CACHE.get(key)
    if not entry:
        return None
    expires_at, data = entry
    if time.time() > expires_at:
        _PREVIEW_CACHE.pop(key, None)
        return None
    return data.model_copy(update={"cached": True})


def _store_cached_preview(key: str, payload: schemas.PublicRepoPreviewResponse) -> None:
    if len(_PREVIEW_CACHE) >= _MAX_CACHE_ENTRIES:
        oldest_key = min(_PREVIEW_CACHE, key=lambda k: _PREVIEW_CACHE[k][0])
        _PREVIEW_CACHE.pop(oldest_key, None)
    _PREVIEW_CACHE[key] = (time.time() + _CACHE_TTL_SECONDS, payload)


@routes.get("/featured")
def list_featured_repos():
    """Return curated open-source starter repositories for un-gated landing exploration."""
    return {"repos": _FEATURED_REPOS}


@routes.get("/preview/{org}/{repo}", response_model=schemas.PublicRepoPreviewResponse)
@limiter.limit("20/minute")
async def preview_public_repo(request: Request, org: str, repo: str):
    """Fetch a read-only public GitHub repository and scored open issues without login."""
    try:
        safe_org = validate_slug(org, "repository owner")
        safe_repo = validate_slug(repo, "repository name")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    full_name = f"{safe_org}/{safe_repo}"
    cache_key = full_name.lower()
    cached = _get_cached_preview(cache_key)
    if cached:
        return cached

    headers = {
        "Accept": "application/vnd.github.v3+json",
        "User-Agent": "Vectr-Public-Preview",
    }
    server_token = os.getenv("GITHUB_PUBLIC_TOKEN", "").strip()
    if server_token:
        headers["Authorization"] = f"Bearer {server_token}"

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            repo_res = await client.get(f"https://api.github.com/repos/{full_name}", headers=headers)
            if repo_res.status_code == 404:
                raise HTTPException(status_code=404, detail=f"Repository '{full_name}' not found on GitHub.")
            if repo_res.status_code in (403, 429):
                raise HTTPException(
                    status_code=503,
                    detail="GitHub public preview quota temporarily reached. Sign in with a GitHub PAT for unlimited browsing.",
                )
            repo_res.raise_for_status()
            repo_data = repo_res.json()

            issues_res = await client.get(
                f"https://api.github.com/repos/{full_name}/issues?state=open&per_page=15",
                headers=headers,
            )
            issues_json = issues_res.json() if issues_res.status_code == 200 else []
    except HTTPException:
        raise
    except httpx.RequestError:
        raise HTTPException(status_code=504, detail="Timed out reaching GitHub API. Please try again.")

    stars = repo_data.get("stargazers_count", 0)
    open_issues_count = repo_data.get("open_issues_count", 0)
    opp_score, congestion, review_time = compute_repo_opportunity(stars, open_issues_count)

    formatted_issues = []
    for item in issues_json:
        if "pull_request" in item:
            continue
        labels = [lbl.get("name", "") for lbl in item.get("labels", []) if lbl.get("name")]
        diff, acceptance = compute_issue_opportunity(labels, item.get("body") or "")
        formatted_issues.append(
            schemas.PublicIssueItem(
                number=item["number"],
                title=item.get("title", ""),
                labels=labels[:4],
                difficulty=diff,
                acceptance_chance=acceptance,
                comments=item.get("comments", 0),
                html_url=item.get("html_url", f"https://github.com/{full_name}/issues/{item['number']}"),
            )
        )
        if len(formatted_issues) >= 6:
            break

    result = schemas.PublicRepoPreviewResponse(
        full_name=repo_data.get("full_name", full_name),
        description=repo_data.get("description") or "No repository description provided.",
        language=repo_data.get("language") or "Multi-language",
        stars=stars,
        open_issues_count=open_issues_count,
        opportunity_score=opp_score,
        congestion=congestion,
        review_time=review_time,
        cached=False,
        issues=formatted_issues,
    )
    _store_cached_preview(cache_key, result)
    return result
