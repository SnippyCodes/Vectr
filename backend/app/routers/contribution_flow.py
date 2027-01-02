from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.limiter import limiter
from app.routers.repos import compute_issue_difficulty, get_github_token
from app.services.github_fork import GitHubError, github_client, load_fork_branch, open_pull_request
from app.utils.encryption import decrypt_pat
from app.utils.repo_analyzer import validate_repo_name, validate_slug
from app.utils.security import get_current_user
from database import get_db

routes = APIRouter(prefix="/contribution", tags=["Contribution Flow"])

POPULAR_ORGS = ["facebook", "vercel", "microsoft", "google", "freeCodeCamp"]
SUPPORTED_LANGUAGES = [
    "Python", "JavaScript", "TypeScript", "Java", "C++", "C#", "Go", "Rust",
    "HTML/CSS", "Ruby", "Swift", "Kotlin", "PHP", "Dart", "Scala", "Shell",
    "Objective-C", "R", "Lua", "Perl", "Haskell", "Elixir", "Clojure",
    "Groovy", "MATLAB", "Assembly", "Vue", "Svelte",
    "SQL", "Solidity", "WebAssembly",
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
@limiter.limit("10/minute")
async def submit_pr(
    request: Request,
    req: schemas.SubmitPRRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if req.issue_number <= 0:
        raise HTTPException(status_code=400, detail="Invalid issue number")
    try:
        validated_repo = validate_repo_name(req.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    try:
        async with github_client(get_github_token(current_user)) as client:
            state = await load_fork_branch(client, validated_repo, req.issue_number)
            html_url, already_open = await open_pull_request(client, state, req.title, req.body)
    except GitHubError as exc:
        raise HTTPException(status_code=exc.status, detail={"user_message": exc.message}) from exc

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
    return {"html_url": html_url, "already_open": already_open, "base": state.base}


@routes.get("/draft-pr-diff")
@limiter.limit("20/minute")
async def get_draft_pr_diff(
    request: Request,
    repo_name: str = Query(...),
    issue_number: int = Query(..., gt=0),
    current_user: models.User = Depends(get_current_user),
):
    try:
        validated_repo = validate_repo_name(repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    try:
        async with github_client(get_github_token(current_user)) as client:
            state = await load_fork_branch(client, validated_repo, issue_number)
    except GitHubError as exc:
        raise HTTPException(status_code=exc.status, detail={"user_message": exc.message}) from exc
    return {
        "diff_stat": state.diff_stat,
        "diff_patch": state.diff_patch,
        "commits": state.commits,
        "base": state.base,
        "head": state.head,
        "fork_detected": bool(state.fork),
    }


_EXPERIENCE_LABELS = {"beginner": ["good first issue", "good-first-issue"], "intermediate": ["help wanted", "help-wanted"]}
_TYPE_LABELS = {
    "bug": ["bug", "type: bug", "kind/bug"],
    "documentation": ["documentation", "docs"],
    "tests": ["tests", "testing", "test"],
    "enhancement": ["enhancement", "feature", "feature request"],
    "good first issue": ["good first issue", "good-first-issue"],
}
_MIN_STARS = 50
_MAX_PER_REPO = 3
_MAX_MATCHES = 30
_ISSUE_SEARCH = """
query($q: String!) {
  search(type: ISSUE, query: $q, first: 80) {
    nodes {
      ... on Issue {
        number title body url state
        comments { totalCount }
        labels(first: 10) { nodes { name } }
        repository { nameWithOwner stargazerCount }
      }
    }
  }
}
"""


def build_issue_query(language: Optional[str], experience: Optional[str], issue_type: Optional[str], org: Optional[str]) -> str:
    """Build a GitHub search for open, unassigned, recently active issues."""
    since = (datetime.now(timezone.utc) - timedelta(days=180)).strftime("%Y-%m-%d")
    parts = ["is:issue", "is:open", "no:assignee", "archived:false", f"updated:>{since}"]
    if language:
        parts.append(f'language:"{"HTML" if language == "HTML/CSS" else language}"')
    if org:
        parts.append(f"org:{org}")
    groups = []
    for labels in (_EXPERIENCE_LABELS.get((experience or "").lower()), _TYPE_LABELS.get((issue_type or "").lower())):
        if labels and labels not in groups:
            groups.append(labels)
            parts.append("label:" + ",".join(f'"{label}"' for label in labels))
    parts.append("sort:reactions-desc")
    return " ".join(parts)


@routes.get("/issues", response_model=schemas.IssueMatchResponse)
@limiter.limit("20/minute")
async def find_issues(
    request: Request,
    language: Optional[str] = Query(None, max_length=40),
    experience: Optional[str] = Query(None, max_length=20),
    issue_type: Optional[str] = Query(None, max_length=40),
    org: Optional[str] = Query(None, max_length=100),
    current_user: models.User = Depends(get_current_user),
):
    """Find unassigned issues across GitHub, or inside one organization."""
    if language and language not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail="Unsupported language")
    try:
        safe_org = validate_slug(org, "organization name") if org else None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    query = build_issue_query(language, experience, issue_type, safe_org)
    try:
        async with github_client(get_github_token(current_user)) as client:
            res = await client.post("/graphql", json={"query": _ISSUE_SEARCH, "variables": {"q": query}})
        data = res.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=504, detail={"user_message": "GitHub search did not respond. Try again."}) from exc
    if res.status_code == 401:
        raise HTTPException(status_code=400, detail="Invalid GitHub PAT token. Please update it in Settings.")
    nodes = ((data.get("data") or {}).get("search") or {}).get("nodes")
    if res.status_code != 200 or nodes is None:
        raise HTTPException(status_code=502, detail={"user_message": "GitHub search is unavailable right now. Try again shortly."})

    matches, per_repo = [], {}
    for node in nodes:
        if not node:
            continue
        repo = node["repository"]
        name = repo["nameWithOwner"]
        if not safe_org and (repo["stargazerCount"] < _MIN_STARS or per_repo.get(name, 0) >= _MAX_PER_REPO):
            continue
        per_repo[name] = per_repo.get(name, 0) + 1
        labels = [label["name"] for label in node["labels"]["nodes"]]
        body = node.get("body") or ""
        matches.append(schemas.IssueMatch(
            repo_name=name,
            stars=repo["stargazerCount"],
            comments=node["comments"]["totalCount"],
            number=node["number"],
            title=node["title"],
            state=node["state"].lower(),
            html_url=node["url"],
            body=body,
            labels=labels,
            difficulty=compute_issue_difficulty(labels, body),
        ))
        if len(matches) >= _MAX_MATCHES:
            break
    return schemas.IssueMatchResponse(issues=matches)
