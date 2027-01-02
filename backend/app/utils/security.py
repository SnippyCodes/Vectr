import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from typing import Dict, Optional

import httpx
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
from fastapi import Depends, Header, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

import models
from app.utils.env import is_production
from database import get_db

_EPHEMERAL_JWT_SECRET = secrets.token_urlsafe(32)


def _get_jwt_secret() -> bytes:
    """Resolve JWT signing secret from environment; fail fast in production if missing."""
    secret = os.getenv("JWT_SECRET") or os.getenv("ENCRYPTION_KEY")
    if not secret:
        if is_production():
            raise RuntimeError("JWT_SECRET (or ENCRYPTION_KEY) must be configured in production")
        secret = _EPHEMERAL_JWT_SECRET
    return secret.encode("utf-8")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(email: str, ttl_seconds: Optional[int] = None, *, firebase_uid: Optional[str] = None) -> str:
    """Create a compact HMAC-SHA256 signed session JWT for the authenticated email."""
    if ttl_seconds is None:
        ttl_days = int(os.getenv("SESSION_TTL_DAYS", "30"))
        ttl_seconds = max(3600, ttl_days * 86400)
    now = int(time.time())
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode("utf-8"))
    claims = {"sub": email.strip().lower(), "iat": now, "exp": now + ttl_seconds,
              "method": "firebase" if firebase_uid else "password"}
    if firebase_uid:
        claims["uid"] = firebase_uid
    payload = _b64url_encode(json.dumps(claims, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = _b64url_encode(hmac.new(_get_jwt_secret(), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def verify_access_token(token: str) -> Optional[dict]:
    """Return signed claims only for sessions issued with an explicit login method."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, sig_b64 = parts
        header = json.loads(_b64url_decode(header_b64))
        if header.get("alg") != "HS256":
            return None

        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = _b64url_encode(hmac.new(_get_jwt_secret(), signing_input, hashlib.sha256).digest())
        if not hmac.compare_digest(sig_b64, expected_sig):
            return None

        payload = json.loads(_b64url_decode(payload_b64))
        exp = payload.get("exp")
        if not isinstance(exp, (int, float)) or exp < time.time():
            return None

        sub = payload.get("sub")
        if not isinstance(sub, str) or not sub or payload.get("method") not in ("password", "firebase"):
            return None
        return payload
    except Exception:
        return None


def get_session_claims(
    authorization: Optional[str] = Header(default=None),
) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")

    token = authorization[7:].strip()
    claims = verify_access_token(token)
    if not claims:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")
    return claims


def get_current_user(claims: dict = Depends(get_session_claims), db: Session = Depends(get_db)) -> models.User:
    user = db.query(models.User).filter(func.lower(models.User.email) == claims["sub"]).first()
    if not user:
        raise HTTPException(status_code=401, detail="User session is no longer valid")
    if claims["method"] == "firebase":
        identity = db.get(models.FirebaseIdentity, claims.get("uid"))
        if not identity or identity.user_email != user.email:
            raise HTTPException(status_code=401, detail="Identity binding no longer valid")
    return user


def is_founder_email(email: str) -> bool:
    """Return True if email matches any address in FOUNDER_EMAILS env var (fail-closed if unset)."""
    raw = os.getenv("FOUNDER_EMAILS", "")
    allowed = {item.strip().lower() for item in raw.split(",") if item.strip()}
    return bool(allowed and email.strip().lower() in allowed)


def require_founder(current_user: models.User = Depends(get_current_user),
                    claims: dict = Depends(get_session_claims)) -> models.User:
    """Restrict access to founder allowlisted users configured via FOUNDER_EMAILS."""
    if claims["method"] != "firebase" or not is_founder_email(current_user.email):
        raise HTTPException(status_code=403, detail="Founder access required")
    return current_user


_FIREBASE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_FIREBASE_CERT_CACHE: Dict[str, object] = {"certs": {}, "expires_at": 0.0}


def _get_firebase_certs(force_refresh: bool = False) -> Dict[str, str]:
    """Fetch and cache Google's public Firebase X.509 signing certificates."""
    now = time.time()
    cached = _FIREBASE_CERT_CACHE.get("certs") or {}
    if not force_refresh and cached and now < float(_FIREBASE_CERT_CACHE.get("expires_at", 0.0)):
        return cached  # type: ignore[return-value]

    resp = httpx.get(_FIREBASE_CERTS_URL, timeout=10.0)
    resp.raise_for_status()
    certs = resp.json()
    if not isinstance(certs, dict) or not certs:
        raise ValueError("Empty Firebase certificate response")

    max_age = 3600
    cc = resp.headers.get("cache-control", "")
    match = re.search(r"max-age=(\d+)", cc)
    if match:
        max_age = max(60, min(86400, int(match.group(1))))

    _FIREBASE_CERT_CACHE["certs"] = certs
    _FIREBASE_CERT_CACHE["expires_at"] = now + max_age
    return certs


def warm_firebase_certs() -> None:
    """Fill the certificate cache early. Sign-in still fetches and reports errors itself."""
    try:
        _get_firebase_certs()
    except (httpx.HTTPError, ValueError):
        pass


def verified_identity(uid, email, verified) -> tuple[str, str]:
    if not isinstance(uid, str) or not uid.strip() or len(uid) > 128:
        raise ValueError("Invalid Firebase subject")
    if verified is not True or not isinstance(email, str) or "@" not in email or len(email) > 100:
        raise ValueError("Verified email required")
    return uid, email.strip().lower()


def verify_firebase_id_token(id_token: str) -> tuple[str, str]:
    """Verify the Firebase signature and identity claims for the configured project."""
    parts = id_token.split(".")
    if len(parts) != 3:
        raise ValueError("Malformed Firebase ID token")
    header_b64, payload_b64, sig_b64 = parts

    header = json.loads(_b64url_decode(header_b64))
    if header.get("alg") != "RS256" or not header.get("kid"):
        raise ValueError("Unsupported Firebase token header")

    kid = header["kid"]
    certs = _get_firebase_certs(force_refresh=False)
    cert_pem = certs.get(kid)
    if not cert_pem:
        certs = _get_firebase_certs(force_refresh=True)
        cert_pem = certs.get(kid)
    if not cert_pem:
        raise ValueError("Unknown Firebase signing key")

    cert = x509.load_pem_x509_certificate(cert_pem.encode("utf-8"))
    public_key = cert.public_key()
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    signature = _b64url_decode(sig_b64)
    public_key.verify(signature, signing_input, padding.PKCS1v15(), hashes.SHA256())

    return firebase_token_identity(id_token)


def firebase_token_identity(id_token: str) -> tuple[str, str]:
    """Validate claims after Google or the local certificate verifier authenticates this token."""
    claims = json.loads(_b64url_decode(id_token.split(".")[1]))
    project_id = os.getenv("FIREBASE_PROJECT_ID", "vectropensource").strip() or "vectropensource"
    now = time.time()

    if claims.get("aud") != project_id:
        raise ValueError("Firebase token audience mismatch")
    if claims.get("iss") != f"https://securetoken.google.com/{project_id}":
        raise ValueError("Firebase token issuer mismatch")
    exp = claims.get("exp")
    if not isinstance(exp, (int, float)) or exp < now:
        raise ValueError("Firebase token expired")
    iat = claims.get("iat")
    if not isinstance(iat, (int, float)) or iat > now + 300:
        raise ValueError("Firebase token issued in the future")
    return verified_identity(claims.get("sub"), claims.get("email"), claims.get("email_verified"))
