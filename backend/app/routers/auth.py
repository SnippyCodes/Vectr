import os
from bcrypt import checkpw, gensalt, hashpw
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.limiter import limiter
from app.utils.encryption import encrypt_pat
from app.utils.security import (
    create_access_token, firebase_token_identity, get_current_user, is_founder_email,
    verified_identity, verify_firebase_id_token,
)
from database import get_db

routes = APIRouter(prefix="/user", tags=["Authentication"])


@routes.post("/signup", response_model=schemas.AuthTokenResponse)
@limiter.limit("10/minute")
def signup(request: Request, payload: schemas.SignupRequest, db: Session = Depends(get_db)):
    clean_email = payload.email.strip().lower()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Valid email is required")
    if len(payload.password.encode("utf-8")) > 72:
        raise HTTPException(status_code=400, detail="Password must be at most 72 bytes")
    if is_founder_email(clean_email):
        raise HTTPException(status_code=403, detail="Verified sign-in required")

    existing_user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email Already Registered")

    level = payload.level or "Intermediate"
    encrypted_pat = encrypt_pat(payload.pat.strip()) if payload.pat and payload.pat.strip() else None
    hashed_password = hashpw(payload.password.encode("utf-8"), gensalt()).decode("utf-8")

    new_user = models.User(
        email=clean_email,
        github_pat=encrypted_pat,
        password=hashed_password,
        experience_lvl=level,
    )
    db.add(new_user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email already registered")

    # Use the values just saved. Reading new_user after the commit would query the database again.
    token = create_access_token(clean_email)
    return schemas.AuthTokenResponse(
        message="Signup Successful",
        email=clean_email,
        has_pat=bool(encrypted_pat),
        experience_level=level,
        access_token=token,
        is_founder=False,
    )


@routes.post("/login", response_model=schemas.AuthTokenResponse)
@limiter.limit("10/minute")
def login(request: Request, payload: schemas.LoginRequest, db: Session = Depends(get_db)):
    clean_email = payload.email.strip().lower()
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()

    if not user:
        raise HTTPException(status_code=401, detail="Invalid username or password")

    try:
        if not checkpw(payload.password.encode("utf-8"), user.password.encode("utf-8")):
            raise HTTPException(status_code=401, detail="Invalid username or password")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid username or password")

    token = create_access_token(user.email)
    return schemas.AuthTokenResponse(
        message="Login Successful",
        email=user.email,
        has_pat=bool(user.github_pat),
        experience_level=user.experience_lvl or "Intermediate",
        access_token=token,
        is_founder=False,
    )


@routes.post("/google-login", response_model=schemas.AuthTokenResponse)
@limiter.limit("20/minute")
def google_login(request: Request, db: Session = Depends(get_db)):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid token")

    firebase_token = auth_header.split(" ", 1)[1].strip()
    try:
        uid, clean_email = verify_firebase_id_token(firebase_token)
    except httpx.HTTPError:
        api_key = os.getenv("FIREBASE_API_KEY", "").strip()
        if not api_key:
            raise HTTPException(status_code=503, detail="Unable to reach Google auth certificates; please try again.")
        url = f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={api_key}"
        try:
            resp = httpx.post(url, json={"idToken": firebase_token}, timeout=15.0)
        except httpx.HTTPError:
            raise HTTPException(status_code=503, detail="Identity provider unavailable")
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid Firebase token")
        try:
            account, = resp.json()["users"]
            uid, clean_email = verified_identity(account.get("localId"), account.get("email"), account.get("emailVerified"))
            if firebase_token_identity(firebase_token) != (uid, clean_email):
                raise ValueError("Firebase account differs from token")
        except (AttributeError, IndexError, KeyError, TypeError, ValueError):
            raise HTTPException(status_code=401, detail="Verified Firebase identity required")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired Firebase token")

    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()

    identity = db.get(models.FirebaseIdentity, uid)
    if identity:
        if not user or identity.user_email != user.email:
            raise HTTPException(status_code=409, detail="Identity binding requires review")
        email, has_pat, level = user.email, bool(user.github_pat), user.experience_lvl or "Intermediate"
    elif user:
        raise HTTPException(status_code=409, detail="Existing account requires explicit linking")
    else:
        email, has_pat, level = clean_email, False, "Intermediate"
        user = models.User(
            email=email,
            github_pat=None,
            password="oauth_managed",
            experience_lvl=level,
        )
        db.add(user)
        try:
            db.flush()
            db.add(models.FirebaseIdentity(uid=uid, user_email=email))
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status_code=409, detail="Identity registration conflict")

    token = create_access_token(email, firebase_uid=uid)
    return schemas.AuthTokenResponse(
        message="Login Successful",
        email=email,
        has_pat=has_pat,
        experience_level=level,
        access_token=token,
        is_founder=is_founder_email(email),
    )


@routes.put("/experience")
def update_experience(
    updated_data: schemas.ExperienceUpdate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.experience_lvl = updated_data.experience_lvl
    db.commit()
    db.refresh(current_user)

    return {
        "message": "Experience level updated successfully!",
        "current_level": current_user.experience_lvl,
    }
