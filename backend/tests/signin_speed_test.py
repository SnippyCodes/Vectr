import httpx
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.exc import OperationalError

import app.main as main
from app.routers import dashboard
from app.utils import security
from database import engine, get_db

client = TestClient(main.app)


def _signup(email, **extra):
    return client.post("/user/signup", json={"email": email, "password": "Passw0rd!x", **extra})


def test_ready_warms_database_and_certificates(monkeypatch):
    calls = []
    monkeypatch.setattr(security, "_get_firebase_certs", lambda: calls.append(1))
    assert client.get("/ready").status_code == 200 and calls == [1]

    def offline():
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(security, "_get_firebase_certs", offline)
    assert client.get("/ready").status_code == 200


def test_ready_reports_database_failure():
    class BrokenSession:
        def execute(self, _):
            raise OperationalError("SELECT 1", {}, Exception("down"))

    main.app.dependency_overrides[get_db] = BrokenSession
    try:
        assert client.get("/ready").status_code == 503
    finally:
        main.app.dependency_overrides.pop(get_db)


def test_signup_does_not_query_again_after_saving():
    statements = []

    def record(conn, cursor, statement, *args):
        statements.append(statement.split()[0].upper())

    event.listen(engine, "before_cursor_execute", record)
    try:
        body = _signup("quick@example.com", level="Advanced").json()
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert statements == ["SELECT", "INSERT"]
    assert (body["email"], body["has_pat"], body["experience_level"]) == ("quick@example.com", False, "Advanced")


def _dashboard_calls(monkeypatch, email, graphql):
    token = _signup(email, pat="ghp_test").json()["access_token"]
    calls = []

    def handler(request):
        calls.append(request.url.path)
        return graphql if request.url.path == "/graphql" else httpx.Response(200, json={"login": "octo"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(dashboard.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler)))
    return client.get("/user/dashboard", headers={"Authorization": f"Bearer {token}"}).json(), calls


def test_dashboard_needs_one_github_request(monkeypatch):
    weeks = [{"contributionDays": [{"date": "2027-01-01", "contributionCount": 3}]}]
    viewer = {"login": "octo", "contributionsCollection": {"contributionCalendar": {"weeks": weeks}}}
    body, calls = _dashboard_calls(monkeypatch, "dash1@example.com", httpx.Response(200, json={"data": {"viewer": viewer}}))
    assert calls == ["/graphql"] and body["user_name"] == "octo"
    assert body["commit_map"] == [{"date": "2027-01-01", "count": 3}]


def test_dashboard_falls_back_and_reports_bad_token(monkeypatch):
    body, calls = _dashboard_calls(monkeypatch, "dash2@example.com", httpx.Response(200, json={"data": None, "errors": [{}]}))
    assert calls == ["/graphql", "/user"] and body["user_name"] == "octo"
    monkeypatch.undo()
    body, _ = _dashboard_calls(monkeypatch, "dash3@example.com", httpx.Response(401, json={}))
    assert body["pat_invalid"] is True
