from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from sqlalchemy import func
import httpx
import os
import models as models
import app.schemas as schemas
from database import get_db
from app.utils.encryption import encrypt_pat
from bcrypt import hashpw, checkpw, gensalt

routes = APIRouter(prefix="/user", tags=["Authentication"])


@routes.post("/signup", response_model=schemas.UserResponse)
def signup(email: str, pat: str, password: str, level: str, db: Session = Depends(get_db)):
    clean_email = email.strip().lower()
    existing_user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email Already Registered")
        
    encrypted_pat = encrypt_pat(pat.strip()) if pat and pat.strip() else None
    
    # Hash the password with bcrypt before storing
    hashed_password = hashpw(password.encode('utf-8'), gensalt()).decode('utf-8')
    
    new_user = models.User(email=clean_email, github_pat=encrypted_pat, password=hashed_password, experience_lvl=level)
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    response = schemas.UserResponse.model_validate(new_user)
    response.raw_pat = pat if pat else ""
    return response


@routes.post("/login")
def login(email: str, password: str, db: Session = Depends(get_db)):
    clean_email = email.strip().lower()
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()

    if not user:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    
    # Verify password using bcrypt (guard against non-bcrypt placeholder hashes)
    try:
        if not checkpw(password.encode('utf-8'), user.password.encode('utf-8')):
            raise HTTPException(status_code=401, detail="Invalid username or password")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid username or password")
        
    return {"message": "Login Successful", "email": user.email, "has_pat": bool(user.github_pat)}


@routes.post("/google-login")
def google_login(request: Request, db: Session = Depends(get_db)):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid token")
        
    token = auth_header.split(" ")[1]
    
    # Firebase API key from environment — NEVER hardcode secrets
    api_key = os.getenv("FIREBASE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="Firebase API key not configured")
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={api_key}"
    resp = httpx.post(url, json={"idToken": token}, timeout=15.0)
    
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid Firebase token")
        
    data = resp.json()
    users = data.get("users", [])
    if not users:
        raise HTTPException(status_code=401, detail="User not found in token")
        
    raw_email = users[0].get("email")
    if not raw_email:
        raise HTTPException(status_code=400, detail="No email associated with this Google account")
        
    clean_email = raw_email.strip().lower()
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    
    has_pat = False
    if not user:
        # Sign up the user automatically (OAuth users don't have a password)
        user = models.User(
            email=clean_email, 
            github_pat=None, 
            password="oauth_managed", 
            experience_lvl="Intermediate"
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    else:
        has_pat = bool(user.github_pat)
        
    return {"message": "Login Successful", "email": user.email, "has_pat": has_pat}


# To update the exp lvl
@routes.put("/{email}/experience")
def updated_exp(email: str, updated_data: schemas.ExperienceUpdate, db: Session = Depends(get_db)): 
    clean_email = email.strip().lower()
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    
    if not user:
        raise HTTPException(status_code=404, detail="User Not Found")
        
    user.experience_lvl = updated_data.experience_lvl
    
    db.commit()
    db.refresh(user)
    
    return {
        "message": "Experience level updated successfully!",
        "current_level": user.experience_lvl
    }


@routes.put("/save-pat")
def save_pat(pat_data: schemas.PATUpdate, db: Session = Depends(get_db)):
    clean_email = pat_data.email.strip().lower()
    clean_pat = pat_data.pat.strip()
    
    if not clean_email:
        raise HTTPException(status_code=400, detail="User email is required.")
    if not clean_pat:
        raise HTTPException(status_code=400, detail="PAT token is required.")

    encrypted_pat = encrypt_pat(clean_pat)
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    
    if not user:
        user = models.User(
            email=clean_email,
            github_pat=encrypted_pat,
            password="oauth_or_pat_managed",
            experience_lvl="Intermediate"
        )
        db.add(user)
    else:
        user.github_pat = encrypted_pat
        
    db.commit()
    db.refresh(user)
    
    return {"message": "GitHub PAT securely linked to your account!"}

