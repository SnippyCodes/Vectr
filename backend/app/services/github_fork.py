"""Read a contributor's fork and open pull requests through the GitHub API."""
from dataclasses import dataclass, field
from typing import List, Optional
from urllib.parse import quote

import httpx

API = "https://api.github.com"
MAX_PATCH_CHARS = 60_000


class GitHubError(Exception):
    """A failure whose message is safe and useful to show to the user."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


@dataclass
class ForkBranch:
    login: str
    upstream: str
    base: str
    branch: str
    fork: Optional[str] = None
    branch_exists: bool = False
    commits: List[str] = field(default_factory=list)
    diff_stat: str = ""
    diff_patch: str = ""

    @property
    def head(self) -> str:
        return f"{self.login}:{self.branch}"

    @property
    def editor_url(self) -> Optional[str]:
        if not self.fork:
            return None
        suffix = f"/tree/{self.branch}" if self.branch_exists else ""
        return f"https://vscode.dev/github/{self.fork}{suffix}"


def issue_branch(issue_number: int) -> str:
    return f"fix/issue-{issue_number}"


def github_client(pat: str) -> httpx.AsyncClient:
    # Renamed repositories answer with a redirect, so redirects must be followed.
    return httpx.AsyncClient(
        base_url=API,
        timeout=20.0,
        follow_redirects=True,
        headers={
            "Authorization": f"Bearer {pat}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "Vectr-App",
        },
    )


def _fail(res: httpx.Response, action: str) -> GitHubError:
    if res.status_code == 401:
        return GitHubError(400, "GitHub rejected your PAT. Reconnect it in Settings.")
    if res.status_code in (403, 429):
        if res.status_code == 429 or res.headers.get("x-ratelimit-remaining") == "0":
            return GitHubError(429, "GitHub rate limit reached. Try again in a few minutes.")
        return GitHubError(403, f"GitHub refused to {action}. Check that your PAT has the public_repo scope.")
    if res.status_code == 404:
        return GitHubError(404, f"GitHub could not {action}: repository not found or not visible to your PAT.")
    return GitHubError(502, f"GitHub could not {action} (HTTP {res.status_code}).")


async def _get(client: httpx.AsyncClient, path: str, action: str, **kwargs) -> httpx.Response:
    try:
        return await client.get(path, **kwargs)
    except httpx.HTTPError as exc:
        raise GitHubError(504, f"Could not reach GitHub to {action}. Try again.") from exc


def _diff_stat(files: list) -> str:
    lines = [f"{f['filename']} | +{f.get('additions', 0)} -{f.get('deletions', 0)}" for f in files]
    added = sum(f.get("additions", 0) for f in files)
    removed = sum(f.get("deletions", 0) for f in files)
    return "\n".join([*lines, f"{len(files)} files changed, +{added} -{removed}"]) if files else ""


def _diff_patch(files: list) -> str:
    patch = "\n".join(
        f"diff --git a/{f.get('previous_filename', f['filename'])} b/{f['filename']}\n{f.get('patch', '(no text diff)')}"
        for f in files
    )
    return patch if len(patch) <= MAX_PATCH_CHARS else patch[:MAX_PATCH_CHARS] + "\n... (diff truncated)"


async def load_fork_branch(client: httpx.AsyncClient, repo_name: str, issue_number: int) -> ForkBranch:
    """Compare the contributor's issue branch with the upstream default branch."""
    user_res = await _get(client, "/user", "verify your account")
    if user_res.status_code != 200:
        raise _fail(user_res, "verify your account")
    login = user_res.json()["login"]

    upstream_res = await _get(client, f"/repos/{repo_name}", "read the repository")
    if upstream_res.status_code != 200:
        raise _fail(upstream_res, "read the repository")
    upstream = upstream_res.json()
    full_name = upstream["full_name"]
    owner, short_name = full_name.split("/", 1)
    state = ForkBranch(login=login, upstream=full_name, base=upstream["default_branch"], branch=issue_branch(issue_number))

    if owner.lower() == login.lower():
        state.fork = full_name
    else:
        fork_res = await _get(client, f"/repos/{login}/{short_name}", "find your fork")
        if fork_res.status_code == 404:
            return state
        if fork_res.status_code != 200:
            raise _fail(fork_res, "find your fork")
        fork = fork_res.json()
        origins = {((fork.get(key) or {}).get("full_name") or "").lower() for key in ("parent", "source")}
        if full_name.lower() not in origins:
            # An unrelated repository that happens to share the name.
            return state
        state.fork = fork["full_name"]

    basehead = f"{quote(state.base, safe='')}...{quote(login, safe='')}:{quote(state.branch, safe='')}"
    compare_res = await _get(client, f"/repos/{full_name}/compare/{basehead}", "compare your branch")
    if compare_res.status_code == 404:
        return state
    if compare_res.status_code != 200:
        raise _fail(compare_res, "compare your branch")
    compare = compare_res.json()
    files = compare.get("files") or []
    state.branch_exists = True
    state.commits = [
        f"{c['sha'][:7]} {((c.get('commit') or {}).get('message') or '').splitlines()[0] if (c.get('commit') or {}).get('message') else ''}".strip()
        for c in compare.get("commits") or []
    ]
    state.diff_stat = _diff_stat(files)
    state.diff_patch = _diff_patch(files)
    return state


async def open_pull_request(client: httpx.AsyncClient, state: ForkBranch, title: str, body: str) -> tuple[str, bool]:
    """Open a pull request. Returns (url, already_existed)."""
    if not state.fork:
        raise GitHubError(409, f"No fork of {state.upstream} found on your account. Fork it first.")
    if not state.branch_exists:
        raise GitHubError(409, f"Branch {state.branch} is not on your fork yet. Push it first.")
    if not state.commits:
        raise GitHubError(409, f"Branch {state.branch} has no commits that are missing from {state.base}.")

    path = f"/repos/{state.upstream}/pulls"
    try:
        res = await client.post(path, json={"title": title, "body": body, "head": state.head, "base": state.base})
    except httpx.HTTPError as exc:
        raise GitHubError(504, "GitHub did not respond. Check your pull requests before retrying.") from exc
    if res.status_code == 201:
        return res.json()["html_url"], False
    if res.status_code != 422:
        raise _fail(res, "open the pull request")

    existing = await _get(client, path, "look for an existing pull request", params={"head": state.head, "state": "open"})
    if existing.status_code == 200 and existing.json():
        return existing.json()[0]["html_url"], True
    payload = res.json()
    reasons = [e.get("message") for e in payload.get("errors") or [] if isinstance(e, dict) and e.get("message")]
    reason = "; ".join(reasons) or payload.get("message") or "validation failed"
    raise GitHubError(409, f"GitHub did not accept the pull request: {reason[:300]}")
