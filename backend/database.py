from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from dotenv import load_dotenv
import os
load_dotenv()


#DATABASE SETUP & MODELS
DATABASE_URL = os.getenv("DATABASE_URL")
if DATABASE_URL:
    if DATABASE_URL.startswith("postgres://"):
        DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg2://", 1)
    elif DATABASE_URL.startswith("postgresql://"):
        DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg2://", 1)

if not DATABASE_URL:
    ENDPOINT = os.getenv("ENDPOINT")
    if ENDPOINT and ENDPOINT != "localhost":
        DB_USER = os.getenv("DB_USER", "postgres")
        DB_PASSWORD = os.getenv("DB_PASSWORD", "")
        # Read Docker secret if available
        if not DB_PASSWORD and os.path.exists("/run/secrets/db_password"):
            try:
                with open("/run/secrets/db_password", "r") as f:
                    DB_PASSWORD = f.read().strip()
            except Exception:
                pass
        DB_NAME = os.getenv("DB_NAME", "postgres")
        DB_SSLMODE = os.getenv("DB_SSLMODE", "prefer")
        DATABASE_URL = f"postgresql+psycopg2://{DB_USER}:{DB_PASSWORD}@{ENDPOINT}:5432/{DB_NAME}?sslmode={DB_SSLMODE}"
    else:
        DATABASE_URL = "sqlite:///./vectr.db"

if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(
        DATABASE_URL,
        connect_args={"check_same_thread": False}
    )
else:
    engine = create_engine(
        DATABASE_URL,
        pool_recycle=280,      # Recycle connections before cloud DB timeout (usually 300s)
        pool_pre_ping=True,    # Test connections before use, auto-reconnect stale ones
        pool_size=5,
        max_overflow=10,
    )
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base() 



def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()