import json

import httpx
import pytest
from fastapi.testclient import TestClient

import models
from app.main import app
from app.routers import ask_nova, contribution_flow
from app.utils.encryption import encrypt_pat
from app.utils.security import create_access_token
from database import SessionLocal

client = TestClient(app)
EMAIL = "dev@example.com"
COMPARE = "/repos/acme/widget/compare/develop...octo:fix%2Fissue-7"
BRANCH = {
    "commits": [{"sha": "abcdef1234", "commit": {"message": "Fix parser\n\nDetails"}}],
    "files": [{"filename": "src/a.py", "additions": 2, "deletions": 1, "patch": "@@ -1 +1,2 @@"}],
}


@pytest.fixture
def github(monkeypatch):
    """A fake GitHub API. Tests override individual routes."""
    routes = {
        ("GET", "/user"): (200, {"login": "octo"}),
        ("GET", "/repos/acme/widget"): (200, {"full_name": "acme/widget", "default_branch": "develop"}),
        ("GET", "/repos/octo/widget"): (200, {"full_name": "octo/widget", "parent": {"full_name": "acme/widget"}}),
        ("GET", COMPARE): (200, BRANCH),
        ("POST", "/repos/acme/widget/pulls"): (201, {"html_url": "https://github.com/acme/widget/pull/9"}),
        ("GET", "/repos/acme/widget/pulls"): (200, []),
    }
    sent = []

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.raw_path.decode().split("?")[0]
        sent.append((request.method, path, request.content))
        status, body = routes.get((request.method, path), (404, {"message": "Not Found"}))
        return httpx.Response(status, json=body)

    def fake_client(pat):
        assert pat == "ghp_test"
        return httpx.AsyncClient(base_url="https://api.github.com", transport=httpx.MockTransport(handler))

    monkeypatch.setattr(contribution_flow, "github_client", fake_client)
    monkeypatch.setattr(ask_nova, "github_client", fake_client)
    with SessionLocal() as db:
        db.add(models.User(email=EMAIL, password="x", experience_lvl="Beginner", github_pat=encrypt_pat("ghp_test")))
        db.commit()
    routes["sent"] = sent
    return routes


def _auth():
    return {"Authorization": f"Bearer {create_access_token(EMAIL)}"}


def _submit():
    body = {"repo_name": "acme/widget", "issue_number": 7, "title": "fix: parser", "body": "Fixes #7"}
    return client.post("/contribution/submit-pr", json=body, headers=_auth())


def _saved():
    with SessionLocal() as db:
        return db.query(models.Contributions).filter_by(user_email=EMAIL).count()


def test_commits_and_diff_come_from_the_pushed_fork_branch(github):
    diff = client.get("/contribution/draft-pr-diff?repo_name=acme/widget&issue_number=7", headers=_auth()).json()
    assert diff["base"] == "develop" and diff["head"] == "octo:fix/issue-7"
    assert diff["diff_stat"].startswith("src/a.py | +2 -1")
    assert "diff --git a/src/a.py b/src/a.py\n@@ -1 +1,2 @@" in diff["diff_patch"]

    res = client.post("/nova/commits", json={"repo_name": "acme/widget", "active_issue_number": 7}, headers=_auth()).json()
    assert res["commits"] == ["abcdef1 Fix parser"]
    assert res["fork_detected"] and res["fork_vscode_url"].endswith("octo/widget/tree/fix/issue-7")


def test_submit_targets_upstream_default_branch(github):
    res = _submit()
    assert res.status_code == 200
    assert res.json() == {"html_url": "https://github.com/acme/widget/pull/9", "already_open": False, "base": "develop"}
    sent = json.loads(next(body for method, _, body in github["sent"] if method == "POST"))
    assert sent["head"] == "octo:fix/issue-7" and sent["base"] == "develop"
    assert _saved() == 1


def test_existing_pull_request_is_returned(github):
    github[("POST", "/repos/acme/widget/pulls")] = (422, {"message": "Validation Failed"})
    github[("GET", "/repos/acme/widget/pulls")] = (200, [{"html_url": "https://github.com/acme/widget/pull/3"}])
    body = _submit().json()
    assert body["already_open"] is True and body["html_url"].endswith("/pull/3")


def test_rejected_pull_request_is_not_recorded(github):
    github[("POST", "/repos/acme/widget/pulls")] = (422, {"message": "Validation Failed", "errors": [{"message": "Body is blank"}]})
    res = _submit()
    assert res.status_code == 409 and "Body is blank" in res.json()["detail"]["user_message"]
    assert _saved() == 0


@pytest.mark.parametrize("route, response, text", [
    (("GET", "/repos/octo/widget"), (404, {}), "No fork"),
    (("GET", "/repos/octo/widget"), (200, {"full_name": "octo/widget", "parent": {"full_name": "other/widget"}}), "No fork"),
    (("GET", COMPARE), (404, {}), "not on your fork"),
    (("GET", COMPARE), (200, {"commits": [], "files": []}), "no commits"),
    (("POST", "/repos/acme/widget/pulls"), (403, {}), "public_repo"),
])
def test_submit_explains_what_is_missing(github, route, response, text):
    github[route] = response
    res = _submit()
    assert res.status_code in (403, 409) and text in res.json()["detail"]["user_message"]
    assert _saved() == 0


def test_issue_search_filters_and_scopes(github):
    def node(repo, number, stars):
        return {
            "number": number, "title": "T", "body": "", "url": "https://github.com/x", "state": "OPEN",
            "comments": {"totalCount": 1}, "labels": {"nodes": [{"name": "good first issue"}]},
            "repository": {"nameWithOwner": repo, "stargazerCount": stars},
        }

    nodes = [node("big/repo", n, 900) for n in range(1, 6)] + [node("tiny/repo", 1, 2)]
    github[("POST", "/graphql")] = (200, {"data": {"search": {"nodes": nodes}}})

    found = client.get("/contribution/issues?language=Python&experience=Beginner&issue_type=Bug", headers=_auth()).json()["issues"]
    assert [i["repo_name"] for i in found] == ["big/repo"] * 3 and found[0]["difficulty"] == "Beginner"
    query = json.loads(github["sent"][-1][2])["variables"]["q"]
    for part in ('language:"Python"', "no:assignee", 'label:"good first issue"', 'label:"bug"'):
        assert part in query

    found = client.get("/contribution/issues?org=acme", headers=_auth()).json()["issues"]
    assert len(found) == 6 and "org:acme" in json.loads(github["sent"][-1][2])["variables"]["q"]
    assert client.get("/contribution/issues", params={"org": "acme repo:secret/x"}, headers=_auth()).status_code == 400
    assert client.get("/contribution/issues", params={"language": 'x" org:y'}, headers=_auth()).status_code == 400
