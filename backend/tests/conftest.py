from pathlib import Path
from tempfile import TemporaryDirectory

import dotenv
import pytest
from cryptography.fernet import Fernet
from sqlalchemy.engine import URL


def require_test_engine(engine, expected_url):
    if engine.url != expected_url:
        raise pytest.UsageError("Refusing database operations on an engine outside the disposable test directory")


_directory = TemporaryDirectory(prefix="vectr-pytest-")
_url = URL.create("sqlite", database=(Path(_directory.name) / "suite.db").as_posix())
_env = pytest.MonkeyPatch()
_env.syspath_prepend(str(Path(__file__).resolve().parents[1]))
_env.setenv("DATABASE_URL", str(_url))
_env.setenv("ENCRYPTION_KEY", Fernet.generate_key().decode())
_env.setenv("JWT_SECRET", Fernet.generate_key().decode())
_env.setenv("FOUNDER_EMAILS", "")
_env.setattr(dotenv, "load_dotenv", lambda *args, **kwargs: False)

# Validate even a module imported before pytest, before importing app.main runs DDL.
import database

require_test_engine(database.engine, _url)


@pytest.fixture(autouse=True)
def clean_database():
    require_test_engine(database.engine, _url)
    database.Base.metadata.drop_all(bind=database.engine)
    database.Base.metadata.create_all(bind=database.engine)
    from app.limiter import limiter
    limiter.reset()


def pytest_unconfigure(config):
    database.engine.dispose()
    _env.undo()
    _directory.cleanup()
