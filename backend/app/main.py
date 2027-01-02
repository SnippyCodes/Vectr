import os
from dotenv import load_dotenv
from pathlib import Path
backend_env = Path(__file__).resolve().parent.parent / '.env'
if backend_env.exists():
    load_dotenv(dotenv_path=backend_env)
load_dotenv()

from fastapi import Depends, FastAPI, HTTPException, Request
# pyrefly: ignore [missing-import]
from fastapi.middleware.cors import CORSMiddleware #To prevent Network Error 
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from app.limiter import limiter
from app.utils.env import is_production
from app.utils.security import warm_firebase_certs

from app.routers import auth, dashboard, PAT_auth, contribution_flow, repos, ask_nova, progress, public_explore, admin_growth, billing, programs
#TO import Local Modules 
import models


from database import engine, get_db
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def initialize_schema(db_engine):
    """Serialize create_all across workers starting against the same database."""
    try:
        with db_engine.begin() as connection:
            if connection.dialect.name == "sqlite":
                connection.exec_driver_sql("BEGIN IMMEDIATE")
            elif connection.dialect.name == "postgresql":
                connection.execute(text("SELECT pg_advisory_xact_lock(719409331)"))
            models.Base.metadata.create_all(bind=connection)
    except Exception as exc:
        raise RuntimeError("Vectr database schema initialization failed") from exc


initialize_schema(engine)

# Interactive API docs are for local development only.
app = FastAPI(**({"docs_url": None, "redoc_url": None, "openapi_url": None} if is_production() else {}))

# Register the limiter to the FastAPI app
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS: production domains only
# Never use "*" with allow_credentials=True - it's a security hole
# that lets any website make authenticated API calls using a visitor's cookies
origins = [
    "https://vectropensource.me",
    "https://www.vectropensource.me",
    "http://localhost:5173",   # local dev only
    "http://127.0.0.1:5173",  # local dev only
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"^https://vectr-[a-z0-9-]+-aaryans-projects-[a-z0-9]+\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

#Plugin in the routers
app.include_router(auth.routes)
app.include_router(dashboard.routes)
app.include_router(PAT_auth.routes)
app.include_router(contribution_flow.routes)
app.include_router(repos.routes)
app.include_router(ask_nova.routes)
app.include_router(progress.routes)
app.include_router(public_explore.routes)
app.include_router(admin_growth.routes)
app.include_router(billing.routes)
app.include_router(programs.routes)

# API ROUTES
@app.get('/')
def read_root():
    return {'status': 'ok', 'service': 'Vectr API'}

@app.get('/ready')
@limiter.limit('30/minute')
def ready(request: Request, db: Session = Depends(get_db)):
    """Called when the site opens, so the database and Google certificates are warm before sign-in."""
    try:
        db.execute(text('SELECT 1'))
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=503, detail='Database unavailable') from exc
    warm_firebase_certs()
    return {'status': 'ready'}

@app.get('/health')
def health_check():
    return {'status': 'healthy', 'service': 'Vectr API', 'version': '1.0.0', 'nova_protocol': 2}
