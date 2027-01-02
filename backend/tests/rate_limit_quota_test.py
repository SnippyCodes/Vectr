import json

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

import models
from app.limiter import client_ip
from app.main import app
from app.routers import ask_nova, billing
from app.services.ai_service import AIError
from app.utils.security import create_access_token
from database import SessionLocal

client = TestClient(app)
ISSUE = {"repo_name": "pallets/flask", "issue_number": 7, "issue_title": "Bug", "issue_body": "Body", "comments": []}


def _request(*forwarded: str) -> Request:
    headers = [(b"x-forwarded-for", value.encode()) for value in forwarded]
    return Request({"type": "http", "headers": headers, "client": ("10.0.0.1", 1)})


def test_client_ip_trusts_only_the_proxy_entry(monkeypatch):
    assert client_ip(_request("1.1.1.1")) == "10.0.0.1"
    monkeypatch.setenv("ENV", "production")
    assert client_ip(_request("6.6.6.6, 1.1.1.1")) == "1.1.1.1"
    assert client_ip(_request("6.6.6.6", "1.1.1.1")) == "1.1.1.1"
    assert client_ip(_request("junk")) == "10.0.0.1"
    assert client_ip(_request()) == "10.0.0.1"


def test_login_is_rate_limited_per_client(monkeypatch):
    monkeypatch.setenv("ENV", "production")
    body = {"email": "a@example.com", "password": "wrong-password"}

    def attempt(ip):
        return client.post("/user/login", json=body, headers={"X-Forwarded-For": ip}).status_code

    assert [attempt("1.1.1.1") for _ in range(11)] == [401] * 10 + [429]
    assert attempt("2.2.2.2") == 401


def test_overlong_password_is_rejected_cleanly():
    res = client.post("/user/signup", json={"email": "long@example.com", "password": "é" * 40})
    assert res.status_code == 400


@pytest.mark.parametrize("path", ["/nova/summarize", "/nova/testing-steps"])
def test_ai_helpers_use_managed_quota(monkeypatch, path):
    monkeypatch.setenv("BILLING_ENABLED", "true")
    ask_nova.nova_testing_steps_locks.clear()

    async def no_analysis(*args):
        return ""

    monkeypatch.setattr(ask_nova, "analyze_and_cache_repo", no_analysis)
    calls = []

    def engine(**kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise AIError("timeout")
        return json.dumps({"summary": "s", "approach": "a", "testing_steps": "t"})

    monkeypatch.setattr(ask_nova, "call_ai_engine", engine)
    email = "helper@example.com"
    with SessionLocal() as db:
        db.add(models.User(email=email, password="x", experience_lvl="Beginner"))
        db.commit()
    auth = {"Authorization": f"Bearer {create_access_token(email)}"}

    res = client.post(path, json=ISSUE, headers=auth)
    assert res.status_code == 402 and res.json()["detail"]["ai_error"] == "plan_required"
    assert calls == []

    with SessionLocal() as db:
        db.add(models.BillingSubscription(
            user_email=email, plan_key="pro_30d_inr", status="active",
            current_period_end=billing._utc_now() + billing.timedelta(days=5),
        ))
        db.commit()

    def used():
        with SessionLocal() as db:
            return db.get(models.UsageQuota, (email, billing._current_period_ym())).used

    assert client.post(path, json=ISSUE, headers=auth).status_code == 502
    assert used() == 0
    assert client.post(path, json=ISSUE, headers=auth).status_code == 200
    assert used() == 1
