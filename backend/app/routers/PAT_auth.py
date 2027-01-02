from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.limiter import limiter
from app.utils.encryption import encrypt_pat
from app.utils.security import get_current_user
from database import get_db

routes = APIRouter(prefix="/user", tags=["Validation"])


@routes.post("/validate-pat")
@limiter.limit("10/minute")
def validate_and_save_pat(
    request: Request,
    pat_data: schemas.PATUpdate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    token = pat_data.pat.strip()
    if not token:
        raise HTTPException(status_code=400, detail="GitHub PAT is required.")

    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github.v3+json",
        "User-Agent": "Vectr-App",
    }

    try:
        res = httpx.get("https://api.github.com/user", headers=headers, timeout=15.0)
        res.raise_for_status()
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 401:
            raise HTTPException(
                status_code=400,
                detail="Invalid GitHub PAT. GitHub returned 'Bad credentials'. Please make sure the token is active and has the 'public_repo' scope.",
            )
        if e.response.status_code == 403:
            raise HTTPException(status_code=400, detail="GitHub API rate limit exceeded or access forbidden for this token.")
        raise HTTPException(status_code=e.response.status_code, detail="Failed to connect to GitHub.")
    except httpx.RequestError:
        raise HTTPException(status_code=504, detail="GitHub connection timed out. Please try again.")

    current_user.github_pat = encrypt_pat(token)
    db.commit()
    db.refresh(current_user)

    github_user = res.json()
    return {
        "message": "GitHub PAT validated and saved successfully",
        "github_username": github_user.get("login"),
    }
