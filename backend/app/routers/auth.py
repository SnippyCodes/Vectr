import os
from bcrypt import checkpw, gensalt, hashpw
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.utils.encryption import encrypt_pat
from app.utils.security import create_access_token, get_current_user, is_founder_email, verify_firebase_id_token
from database import get_db

routes = APIRouter(prefix="/user", tags=["Authentication"])


@routes.post("/signup", response_model=schemas.AuthTokenResponse)
def signup(payload: schemas.SignupRequest, db: Session = Depends(get_db)):
    clean_email = payload.email.strip().lower()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Valid email is required")

    existing_user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email Already Registered")

    encrypted_pat = encrypt_pat(payload.pat.strip()) if payload.pat and payload.pat.strip() else None
    hashed_password = hashpw(payload.password.encode("utf-8"), gensalt()).decode("utf-8")

    new_user = models.User(
        email=clean_email,
        github_pat=encrypted_pat,
        password=hashed_password,
        experience_lvl=payload.level or "Intermediate",
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    token = create_access_token(new_user.email)
    return schemas.AuthTokenResponse(
        message="Signup Successful",
        email=new_user.email,
        has_pat=bool(new_user.github_pat),
        experience_level=new_user.experience_lvl,
        access_token=token,
        is_founder=is_founder_email(new_user.email),
    )


@routes.post("/login", response_model=schemas.AuthTokenResponse)
def login(payload: schemas.LoginRequest, db: Session = Depends(get_db)):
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
        is_founder=is_founder_email(user.email),
    )


@routes.post("/google-login", response_model=schemas.AuthTokenResponse)
def google_login(request: Request, db: Session = Depends(get_db)):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid token")

    firebase_token = auth_header.split(" ", 1)[1].strip()
    clean_email = None

    try:
        clean_email = verify_firebase_id_token(firebase_token)
    except httpx.HTTPError:
        api_key = os.getenv("FIREBASE_API_KEY", "").strip()
        if not api_key:
            raise HTTPException(status_code=503, detail="Unable to reach Google auth certificates; please try again.")
        url = f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={api_key}"
        resp = httpx.post(url, json={"idToken": firebase_token}, timeout=15.0)
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid Firebase token")
        users = resp.json().get("users", [])
        raw_email = users[0].get("email") if users else None
        if not raw_email:
            raise HTTPException(status_code=400, detail="No email associated with this account")
        clean_email = raw_email.strip().lower()
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired Firebase token")

    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()

    if not user:
        user = models.User(
            email=clean_email,
            github_pat=None,
            password="oauth_managed",
            experience_lvl="Intermediate",
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    token = create_access_token(user.email)
    return schemas.AuthTokenResponse(
        message="Login Successful",
        email=user.email,
        has_pat=bool(user.github_pat),
        experience_level=user.experience_lvl or "Intermediate",
        access_token=token,
        is_founder=is_founder_email(user.email),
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
