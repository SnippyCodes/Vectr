import os


def is_production() -> bool:
    return any(os.getenv(name, "").strip().lower() == "production" for name in ("ENV", "ENVIRONMENT"))
