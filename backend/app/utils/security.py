import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Optional

from fastapi import Depends, Header, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

import models
from database import get_db

_EPHEMERAL_JWT_SECRET = secrets.token_urlsafe(32)


def _get_jwt_secret() -> bytes:
    """Resolve JWT signing secret from environment; fail fast in production if missing."""
    secret = os.getenv("JWT_SECRET") or os.getenv("ENCRYPTION_KEY")
    if not secret:
        is_prod = os.getenv("ENV", "").lower() == "production" or os.getenv("ENVIRONMENT", "").lower() == "production"
        if is_prod:
            raise RuntimeError("JWT_SECRET (or ENCRYPTION_KEY) must be configured in production")
        secret = _EPHEMERAL_JWT_SECRET
    return secret.encode("utf-8")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(email: str, ttl_seconds: int = 86400 * 7) -> str:
    """Create a compact HMAC-SHA256 signed session JWT for the authenticated email."""
    now = int(time.time())
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode("utf-8"))
    payload = _b64url_encode(
        json.dumps({"sub": email.strip().lower(), "iat": now, "exp": now + ttl_seconds}, separators=(",", ":")).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = _b64url_encode(hmac.new(_get_jwt_secret(), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def verify_access_token(token: str) -> Optional[str]:
    """Verify HMAC-SHA256 signed JWT and return the subject email, or None if invalid/expired."""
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
        return sub.strip().lower() if isinstance(sub, str) and sub.strip() else None
    except Exception:
        return None


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> models.User:
    """Authenticate request via Bearer session JWT and resolve the User record."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")

    token = authorization[7:].strip()
    email = verify_access_token(token)
    if not email:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")

    user = db.query(models.User).filter(func.lower(models.User.email) == email).first()
    if not user:
        raise HTTPException(status_code=401, detail="User session is no longer valid")
    return user
