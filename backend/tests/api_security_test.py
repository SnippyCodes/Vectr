import os
import sys
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

# Ensure backend directory is importable regardless of working directory
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("ENCRYPTION_KEY", Fernet.generate_key().decode())
os.environ.setdefault("DATABASE_URL", f"sqlite:///{BACKEND_DIR / 'test_vectr.db'}")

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
from database import Base, engine  # noqa: E402


@pytest.fixture(autouse=True)
def clean_database():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client():
    return TestClient(app)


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
