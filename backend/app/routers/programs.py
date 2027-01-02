import asyncio
import re
import time
from datetime import datetime, timezone
from typing import List, Optional

import httpx
from fastapi import APIRouter, Request

import app.schemas as schemas
from app.data.programs import GSOC_LATEST_KNOWN_YEAR, GSOC_ORGS_PUBLISHED, PROGRAMS
from app.limiter import limiter

routes = APIRouter(prefix="/programs", tags=["Programs"])

_CACHE_SECONDS = 86400
_RETRY_SECONDS = 300
_GITHUB_RE = re.compile(r"^https?://(?:www\.)?github\.com/(?:orgs/)?([A-Za-z0-9-]+)(?:/([A-Za-z0-9_.-]+))?", re.I)
_cache: dict = {"expires": 0.0, "year": None, "orgs": []}
_refresh_lock = asyncio.Lock()


def _safe_url(value) -> Optional[str]:
    """Only pass through web links, since the browser renders them as hrefs."""
    return value if isinstance(value, str) and re.match(r"^https?://", value, re.I) else None


def _parse_org(raw: dict, year: int) -> schemas.GsocOrg:
    source = _safe_url(raw.get("source_code"))
    match = _GITHUB_RE.match(source or "")
    owner, repo = match.groups() if match else (None, None)
    return schemas.GsocOrg(
        name=raw["name"],
        tagline=raw.get("tagline") or "",
        tech_tags=raw.get("tech_tags") or [],
        topic_tags=raw.get("topic_tags") or [],
        url=f"https://summerofcode.withgoogle.com/programs/{year}/organizations/{raw['slug']}",
        ideas_url=_safe_url(raw.get("ideas_link")),
        guidance_url=_safe_url(raw.get("contributor_guidance_url")),
        ai_policy_url=_safe_url(raw.get("ai_policy_url")),
        source_url=source,
        github_owner=owner,
        github_repo=f"{owner}/{repo.removesuffix('.git')}" if repo else None,
    )


def _candidate_years() -> List[int]:
    today = datetime.now(timezone.utc).date().isoformat()
    published = [year for year, date in GSOC_ORGS_PUBLISHED.items() if today >= date]
    return sorted({*published, GSOC_LATEST_KNOWN_YEAR}, reverse=True)


async def _refresh_orgs() -> None:
    async with httpx.AsyncClient(timeout=15.0) as client:
        for year in _candidate_years():
            try:
                res = await client.get(f"https://summerofcode.withgoogle.com/api/program/{year}/organizations/")
                rows = res.json() if res.status_code == 200 else None
                orgs = [_parse_org(row, year) for row in rows] if isinstance(rows, list) else []
            except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
                orgs = []
            if orgs:
                _cache.update(expires=time.time() + _CACHE_SECONDS, year=year, orgs=sorted(orgs, key=lambda o: o.name.lower()))
                return
    # Keep serving any older list and try again soon.
    _cache["expires"] = time.time() + _RETRY_SECONDS


@routes.get("", response_model=List[schemas.Program])
def list_programs():
    """Open source programs with organizer-published dates."""
    return PROGRAMS


@routes.get("/gsoc/orgs", response_model=schemas.GsocOrgsResponse)
@limiter.limit("30/minute")
async def list_gsoc_orgs(request: Request):
    """Latest published GSoC organizations. An empty list means Google's feed is unavailable."""
    if time.time() >= _cache["expires"]:
        # Concurrent visitors wait for the first refresh instead of seeing an empty list.
        async with _refresh_lock:
            if time.time() >= _cache["expires"]:
                await _refresh_orgs()
    year = _cache["year"] or GSOC_LATEST_KNOWN_YEAR
    return schemas.GsocOrgsResponse(
        year=year,
        source_url=f"https://summerofcode.withgoogle.com/programs/{year}/organizations",
        orgs=_cache["orgs"],
    )
