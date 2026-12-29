import os
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app  # noqa: E402
from app.services.ai_service import call_ai_engine  # noqa: E402
from app.utils.encryption import decrypt_pat, encrypt_pat  # noqa: E402
from app.utils.repo_analyzer import (  # noqa: E402
    WORKSPACES_DIR,
    git_auth_env,
    safe_workspace_path,
    validate_branch_name,
    validate_repo_name,
    validate_slug,
)


@pytest.fixture()
def client():
    return TestClient(app)


def test_nova_key_and_model_routing(client, monkeypatch):
    monkeypatch.setenv("USE_NOVA", "true")
    token = client.post("/user/signup", json={
        "email": "chat@example.com", "password": "strong-password-1", "level": "Intermediate",
    }).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}", "X-AI-Provider": "groq",
               "X-AI-Key": "gsk_test_fixture", "X-AI-Model": "gsk_test_fixture"}
    body = {"repo_name": "octocat/hello-world", "issues_context": [],
            "messages": [{"role": "user", "content": "How should I start?"}]}
    with patch("app.services.ai_service.httpx.post") as post:
        res = client.post("/nova/ask", headers=headers, json=body)
        assert res.json()["detail"] == {"ai_error": "invalid_model"}
        post.assert_not_called()
        headers["X-AI-Model"] = "llama-3.3-70b-versatile"
        post.return_value = httpx.Response(401, text="gsk_test_fixture")
        res = client.post("/nova/ask", headers=headers, json=body)
        assert res.status_code == 502
        assert res.json() == {"detail": {"ai_error": "invalid_key"}}
        post.assert_called_once()
        assert post.call_args.kwargs["headers"]["Authorization"] == "Bearer gsk_test_fixture"
        assert post.call_args.kwargs["json"]["model"] == headers["X-AI-Model"]
        post.return_value = httpx.Response(200, json={"choices": [{"message": {"content": "Run the tests."}}]})
        assert client.post("/nova/ask", headers=headers, json=body).json()["reply"] == "Run the tests."


def test_health_and_root(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "healthy"
    assert client.get("/").status_code == 200


def test_signup_login_json_body_and_auth_enforcement(client):
    # Query-string credentials must not work (422 missing JSON body)
    res_qs = client.post("/user/signup?email=a@b.com&password=secret123")
    assert res_qs.status_code == 422

    # Valid JSON signup returns bearer token
    signup = client.post(
        "/user/signup",
        json={"email": "Alice@Example.com", "password": "strong-password-1", "level": "Intermediate"},
    )
    assert signup.status_code == 200
    data = signup.json()
    assert data["email"] == "alice@example.com"
    assert data["access_token"]
    assert data["has_pat"] is False

    # Wrong password rejected
    bad_login = client.post(
        "/user/login",
        json={"email": "alice@example.com", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # Valid JSON login returns token
    login = client.post(
        "/user/login",
        json={"email": "alice@example.com", "password": "strong-password-1"},
    )
    assert login.status_code == 200
    assert login.json()["access_token"]


def test_unauthenticated_requests_rejected_and_idor_isolated(client):
    assert client.get("/user/dashboard").status_code == 401
    assert client.post("/user/validate-pat", json={"pat": "ghp_test"}).status_code == 401
    assert client.get("/progress/owner/repo/1").status_code == 401
    assert client.get("/contribution/start").status_code == 401
    assert client.get("/repos/octocat/hello-world/issues").status_code == 401
    assert client.post("/nova/commits", json={"repo_name": "octocat/hello-world", "active_issue_number": 1}).status_code == 401

    alice_res = client.post("/user/signup", json={"email": "alice@example.com", "password": "password-alice-1"})
    bob_res = client.post("/user/signup", json={"email": "bob@example.com", "password": "password-bob-2"})
    assert alice_res.status_code == 200
    assert bob_res.status_code == 200
    alice = alice_res.json()
    bob = bob_res.json()

    alice_hdr = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_hdr = {"Authorization": f"Bearer {bob['access_token']}"}

    # Alice saves progress on owner/repo#42
    save = client.post(
        "/progress/",
        headers=alice_hdr,
        json={"repo_name": "owner/repo", "issue_number": 42, "issue_title": "Bug", "issue_summary": "Alice secret notes"},
    )
    assert save.status_code == 200

    # Bob queries the same repo/issue and must NOT receive Alice's saved data
    bob_prog = client.get("/progress/owner/repo/42", headers=bob_hdr)
    assert bob_prog.status_code == 200
    assert bob_prog.json()["user_email"] == "bob@example.com"
    assert bob_prog.json()["issue_summary"] == ""

    # Dead CodeStudio endpoints stay removed
    assert client.get("/repos/owner/repo/file-tree", headers=alice_hdr).status_code == 404


def test_encryption_never_falls_back_to_ciphertext():
    encrypted = encrypt_pat("ghp_super_secret_token")
    assert encrypted != "ghp_super_secret_token"
    assert decrypt_pat(encrypted) == "ghp_super_secret_token"

    with pytest.raises(ValueError):
        decrypt_pat("not-valid-fernet-ciphertext")


def test_repo_analyzer_rejects_injection_and_path_traversal():
    assert validate_repo_name("fastapi/fastapi") == "fastapi/fastapi"
    assert validate_branch_name("fix/issue-42_test") == "fix/issue-42_test"
    assert validate_slug("octocat", "org") == "octocat"

    for bad_repo in ["owner/repo;rm -rf /", "../etc/passwd", "owner/repo$(id)", "--upload-pack=evil/repo", "onlyonepart"]:
        with pytest.raises(ValueError):
            validate_repo_name(bad_repo)

    for bad_branch in ["-u=evil", "feat..main", "branch;whoami", "feat/foo bar"]:
        with pytest.raises(ValueError):
            validate_branch_name(bad_branch)

    # Path traversal containment
    good_dir = safe_workspace_path("owner__repo")
    assert good_dir.startswith(os.path.realpath(WORKSPACES_DIR))
    with pytest.raises(ValueError):
        safe_workspace_path("../escape")

    env = git_auth_env("ghp_secret123")
    assert env["GIT_CONFIG_COUNT"] == "1"
    assert env["GIT_TERMINAL_PROMPT"] == "0"
    assert env["GIT_CONFIG_VALUE_0"].startswith("AUTHORIZATION: basic ")


def test_ai_service_rotates_on_429_rate_limit():
    called_models = []

    def fake_post(url, headers=None, json=None, timeout=45.0):
        model = json["model"]
        called_models.append(model)
        if len(called_models) == 1:
            return httpx.Response(429, json={"error": {"message": "Rate limit exceeded"}})
        return httpx.Response(200, json={"choices": [{"message": {"content": "Rotated reply OK"}}]})

    with patch("app.services.ai_service.httpx.post", side_effect=fake_post):
        out = call_ai_engine(
            messages=[{"role": "user", "content": "Hi"}],
            provider="groq",
            api_key="gsk_fake_test_key",
            model="llama-3.3-70b-versatile",
        )

    assert out == "Rotated reply OK"
    assert called_models == ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]


def test_public_preview_validation_caching_and_featured(client):
    featured = client.get("/public/featured")
    assert featured.status_code == 200
    assert len(featured.json()["repos"]) >= 3

    # Reject invalid slugs (path traversal / injection attempt)
    assert client.get("/public/preview/invalid$org/repo").status_code == 400

    calls = []

    async def fake_get(self, url, **kwargs):
        calls.append(url)
        if url.endswith("/repos/tiangolo/fastapi"):
            return httpx.Response(
                200,
                json={
                    "full_name": "tiangolo/fastapi",
                    "description": "FastAPI framework",
                    "language": "Python",
                    "stargazers_count": 5000,
                    "open_issues_count": 40,
                },
                request=httpx.Request("GET", url),
            )
        return httpx.Response(
            200,
            json=[
                {
                    "number": 101,
                    "title": "Docs improvement",
                    "labels": [{"name": "good first issue"}],
                    "body": "Small docs tweak",
                    "comments": 1,
                    "html_url": "https://github.com/tiangolo/fastapi/issues/101",
                },
                {
                    "number": 102,
                    "title": "PR item should be filtered out",
                    "pull_request": {"url": "https://api.github.com/..."},
                    "labels": [],
                    "body": "",
                },
            ],
            request=httpx.Request("GET", url),
        )

    from app.routers import public_explore

    public_explore._PREVIEW_CACHE.clear()
    with patch("app.routers.public_explore.httpx.AsyncClient.get", new=fake_get):
        first = client.get("/public/preview/tiangolo/fastapi")
        second = client.get("/public/preview/tiangolo/fastapi")

    assert first.status_code == 200
    body = first.json()
    assert body["cached"] is False
    assert body["opportunity_score"] > 0
    assert len(body["issues"]) == 1
    assert body["issues"][0]["difficulty"] == "Beginner"

    assert second.status_code == 200
    assert second.json()["cached"] is True
    assert len(calls) == 2  # Second request hit TTL cache cleanly


def test_founder_growth_metrics_fail_closed_and_aggregation(client, monkeypatch):
    # Unauthenticated rejected
    assert client.get("/admin/growth-metrics").status_code == 401

    monkeypatch.setenv("FOUNDER_EMAILS", "founder@vectropensource.me")
    with patch("app.routers.auth.verify_firebase_id_token", return_value=("uid-founder", "founder@vectropensource.me")):
        founder = client.post("/user/google-login", headers={"Authorization": "Bearer test"}).json()
    member = client.post("/user/signup", json={"email": "dev@example.com", "password": "member-pass-1"}).json()

    assert founder["is_founder"] is True
    assert member["is_founder"] is False

    # Non-founder blocked (403)
    assert client.get("/admin/growth-metrics", headers={"Authorization": f"Bearer {member['access_token']}"}).status_code == 403

    # Founder allowed (200)
    res = client.get("/admin/growth-metrics", headers={"Authorization": f"Bearer {founder['access_token']}"})
    assert res.status_code == 200
    data = res.json()
    assert data["total_users"] == 2
    assert data["pat_connected_users"] == 0
    assert data["prs_submitted"] == 0

    # Fail-closed when FOUNDER_EMAILS is unset
    monkeypatch.delenv("FOUNDER_EMAILS", raising=False)
    assert client.get("/admin/growth-metrics", headers={"Authorization": f"Bearer {founder['access_token']}"}).status_code == 403


@pytest.mark.parametrize("verified", [True, False, None, "true"])
def test_google_login_verifies_firebase_jwt_without_firebase_api_key(client, monkeypatch, verified):
    import base64
    import datetime
    import json
    import time
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding, rsa
    from cryptography.x509.oid import NameOID

    monkeypatch.delenv("FIREBASE_API_KEY", raising=False)
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "vectropensource")

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "securetoken.system.gserviceaccount.com")])
    now_dt = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now_dt - datetime.timedelta(minutes=5))
        .not_valid_after(now_dt + datetime.timedelta(days=1))
        .sign(private_key, hashes.SHA256())
    )
    cert_pem = cert.public_bytes(serialization.Encoding.PEM).decode("utf-8")

    def b64u(raw: bytes) -> str:
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")

    now = int(time.time())
    hdr = b64u(json.dumps({"alg": "RS256", "kid": "test-kid-1"}).encode("utf-8"))
    pay = b64u(
        json.dumps(
            {
                "aud": "vectropensource",
                "iss": "https://securetoken.google.com/vectropensource",
                "sub": "firebase-uid-123",
                "email": "OAuthUser@Example.com",
                **({"email_verified": verified} if verified is not None else {}),
                "iat": now - 10,
                "exp": now + 3600,
            }
        ).encode("utf-8")
    )
    sig = b64u(private_key.sign(f"{hdr}.{pay}".encode("ascii"), padding.PKCS1v15(), hashes.SHA256()))
    fake_firebase_jwt = f"{hdr}.{pay}.{sig}"

    from app.utils import security

    security._FIREBASE_CERT_CACHE["certs"] = {}
    security._FIREBASE_CERT_CACHE["expires_at"] = 0.0

    def fake_cert_get(url, timeout=10.0):
        return httpx.Response(
            200,
            json={"test-kid-1": cert_pem},
            headers={"cache-control": "public, max-age=3600"},
            request=httpx.Request("GET", url),
        )

    with patch("app.utils.security.httpx.get", side_effect=fake_cert_get):
        res = client.post("/user/google-login", headers={"Authorization": f"Bearer {fake_firebase_jwt}"})

    if verified is not True:
        assert res.status_code == 401
        return
    assert res.status_code == 200
    body = res.json()
    assert body["email"] == "oauthuser@example.com"
    assert body["access_token"]


def test_sqlalchemy_postgres_url_uses_psycopg2_driver():
    from sqlalchemy import create_engine

    engine_pg = create_engine("postgresql+psycopg2://user:pass@localhost/neondb?sslmode=require")
    assert engine_pg.dialect.driver == "psycopg2"
