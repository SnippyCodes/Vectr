import base64
import json
import time
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

import models
from app.bind_firebase_identity import bind_reviewed_identity
from app.main import app, initialize_schema
from app.utils.repo_analyzer import _static_test_inventory, get_readme_content
from database import SessionLocal, engine
from tests.conftest import require_test_engine


def firebase_login(client, uid, email):
    with patch("app.routers.auth.verify_firebase_id_token", return_value=(uid, email)):
        return client.post("/user/google-login", headers={"Authorization": "Bearer fixture"})


def test_existing_schema_and_initialization_failure(tmp_path):
    old = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with old.begin() as conn:
        models.User.__table__.create(conn)
        conn.execute(models.User.__table__.insert().values(email="old@example.com", password="oauth_managed", experience_lvl="Beginner"))
    for _ in range(2):
        initialize_schema(old)
    assert "FirebaseIdentity" in inspect(old).get_table_names()
    with old.connect() as conn:
        assert conn.execute(text('SELECT email FROM "UserInfo"')).scalar_one() == "old@example.com"
    old.dispose()
    inaccessible = create_engine(f"sqlite:///{tmp_path / 'missing' / 'db'}")
    with pytest.raises(RuntimeError, match="schema initialization failed") as err:
        initialize_schema(inaccessible)
    assert err.value.__cause__ is not None


def test_fixture_rejects_inherited_engine(tmp_path):
    inherited = create_engine(f"sqlite:///{tmp_path / 'other.db'}")
    with pytest.raises(pytest.UsageError):
        require_test_engine(inherited, engine.url)
    assert not (tmp_path / "other.db").exists()


def test_password_and_legacy_sessions_and_link_conflicts(monkeypatch):
    credentials = {"email": "member@example.com", "password": "example-pass-123"}
    with TestClient(app) as client:
        signup = client.post("/user/signup", json=credentials).json()
        monkeypatch.setenv("FOUNDER_EMAILS", "member@example.com,reserved@example.com")
        assert client.post("/user/signup", json={**credentials, "email": "reserved@example.com"}).status_code == 403
        login = client.post("/user/login", json=credentials).json()
        for session in (signup, login):
            assert session["is_founder"] is False
            headers = {"Authorization": "Bearer " + session["access_token"]}
            assert client.get("/admin/growth-metrics", headers=headers).status_code == 403
        assert firebase_login(client, "uid1", credentials["email"]).status_code == 409
        from app.utils import security
        dumps = json.dumps
        def old_payload(value, **kwargs):
            return dumps({k: v for k, v in value.items() if k != "method"}, **kwargs)
        with patch.object(security.json, "dumps", side_effect=old_payload):
            old = security.create_access_token(credentials["email"])
        assert client.get("/admin/growth-metrics", headers={"Authorization": "Bearer " + old}).status_code == 401


def test_reviewed_binding_and_collision_rollback():
    email = "legacy@example.com"
    with SessionLocal.begin() as db:
        db.add_all([models.User(email=e, password=p, experience_lvl="Beginner") for e, p in (
            (email, "oauth_managed"), ("other@example.com", "oauth_managed"), ("password@example.com", "hash"))])
    with TestClient(app) as client:
        assert firebase_login(client, "reviewed", email).status_code == 409
        with SessionLocal() as db:
            assert bind_reviewed_identity(db, email, "reviewed") == "Identity bound"
            assert bind_reviewed_identity(db, email, "reviewed") == "Identity already bound"
            for account, uid in ((email, "new"), ("other@example.com", "reviewed"), ("password@example.com", "x")):
                with pytest.raises(ValueError, match="Manual review"):
                    bind_reviewed_identity(db, account, uid)
        assert firebase_login(client, "reviewed", email).status_code == 200
        assert firebase_login(client, "other", email).status_code == 409
        assert firebase_login(client, "reviewed", "new@example.com").status_code == 409
        with engine.begin() as conn:
            conn.exec_driver_sql("""CREATE TRIGGER binding_failure BEFORE INSERT ON "FirebaseIdentity"
                BEGIN SELECT RAISE(ABORT, 'simulated constraint conflict'); END""")
        assert firebase_login(client, "fresh", "fresh@example.com").status_code == 409
        with SessionLocal() as db:
            assert db.get(models.User, "fresh@example.com") is None
            assert db.get(models.FirebaseIdentity, "reviewed").user_email == email


@pytest.mark.parametrize("verified,status", [(True, 200), (False, 401), (None, 401), ("true", 401)])
def test_lookup_requires_verified_matching_identity(monkeypatch, verified, status):
    email = "lookup@example.com"
    monkeypatch.setenv("FIREBASE_API_KEY", "fixture")
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "fixture")
    claims = dict(sub="uid", email=email, email_verified=True, aud="fixture",
                  iss="https://securetoken.google.com/fixture", iat=time.time(), exp=time.time()+60)
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode()
    headers = {"Authorization": f"Bearer header.{payload}.sig"}
    account = dict(localId="uid", email=email, emailVerified=verified)
    with TestClient(app) as client, patch("app.routers.auth.verify_firebase_id_token", side_effect=httpx.ConnectError("offline")), patch("app.routers.auth.httpx.post") as lookup:
        lookup.return_value = httpx.Response(200, json={"users": [account]})
        assert client.post("/user/google-login", headers=headers).status_code == status
        lookup.return_value = httpx.Response(200, json={"users": [{**account, "emailVerified": True, "localId": "different"}]})
        assert client.post("/user/google-login", headers=headers).status_code == 401


def test_bounded_checkout_reads(tmp_path):
    (tmp_path / "README.md").write_text("a" * 20000)
    import os
    real_fdopen = os.fdopen
    reads = []
    def tracked_open(*args, **kwargs):
        stream = real_fdopen(*args, **kwargs)
        read = stream.read
        def tracked_read(limit):
            reads.append(limit)
            return read(limit)
        stream.read = tracked_read
        return stream
    with patch("app.utils.repo_analyzer.os.fdopen", side_effect=tracked_open):
        assert get_readme_content(str(tmp_path)) == "a" * 2000
    assert reads == [2000]


def test_checkout_links_are_skipped(tmp_path):
    checkout = tmp_path / "repo"
    checkout.mkdir()
    target = tmp_path / "fixture.txt"
    target.write_text('{"scripts":{"test":"sample"}}')
    try:
        (checkout / "README.md").symlink_to(target)
        (checkout / "package.json").symlink_to(target)
    except OSError as exc:
        pytest.skip(f"File symlinks unavailable: {exc}")
    assert get_readme_content(str(checkout)) == "No README content found."
    assert "package.json" not in _static_test_inventory(str(checkout))
