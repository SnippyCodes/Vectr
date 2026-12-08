import os
from pathlib import Path
from cryptography.fernet import Fernet, InvalidToken
from dotenv import load_dotenv

# Load environment variables from backend directory or cwd
backend_env = Path(__file__).resolve().parent.parent.parent / '.env'
if backend_env.exists():
    load_dotenv(dotenv_path=backend_env)
load_dotenv()

ENCRYPTION_KEY = os.getenv("ENCRYPTION_KEY")

if not ENCRYPTION_KEY:
    is_prod = os.getenv("ENV", "").lower() == "production" or os.getenv("ENVIRONMENT", "").lower() == "production"
    if is_prod:
        raise RuntimeError("ENCRYPTION_KEY must be set in production")
    ENCRYPTION_KEY = Fernet.generate_key().decode()
    print("WARNING: No ENCRYPTION_KEY found in .env; generated ephemeral dev key (stored PATs will not persist across restarts).")

cipher_suite = Fernet(ENCRYPTION_KEY.encode())


def encrypt_pat(pat: str) -> str:
    """Encrypts a plain text GitHub PAT."""
    return cipher_suite.encrypt(pat.encode()).decode()


def decrypt_pat(encrypted_pat: str) -> str:
    """Decrypts an encrypted GitHub PAT back to plain text. Never returns ciphertext on failure."""
    try:
        return cipher_suite.decrypt(encrypted_pat.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("Stored GitHub PAT cannot be decrypted with the current ENCRYPTION_KEY") from exc
