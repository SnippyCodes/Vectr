"""Operator entry point for binding a separately verified legacy OAuth account."""
import argparse

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

import models
from database import SessionLocal


def bind_reviewed_identity(db, email: str, uid: str) -> str:
    email = email.strip().lower()
    if not email or "@" not in email or not uid.strip() or len(uid) > 128 or uid != uid.strip():
        raise ValueError("Provide the exact reviewed Firebase UID and account email")
    try:
        with db.begin():
            users = db.scalars(select(models.User).where(func.lower(models.User.email) == email).with_for_update()).all()
            if len(users) != 1 or users[0].password != "oauth_managed":
                raise ValueError("Manual review required: expected one existing OAuth-only account")
            stored_email = users[0].email
            bindings = db.scalars(select(models.FirebaseIdentity).where(or_(
                models.FirebaseIdentity.uid == uid, models.FirebaseIdentity.user_email == stored_email
            ))).all()
            if bindings:
                if len(bindings) == 1 and (bindings[0].uid, bindings[0].user_email) == (uid, stored_email):
                    return "Identity already bound"
                raise ValueError("Manual review required: conflicting identity binding")
            db.add(models.FirebaseIdentity(uid=uid, user_email=stored_email))
    except IntegrityError as exc:
        raise ValueError("Concurrent identity change: review and retry") from exc
    return "Identity bound"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True)
    parser.add_argument("--uid", required=True)
    args = parser.parse_args()
    with SessionLocal() as db:
        try:
            print(bind_reviewed_identity(db, args.email, args.uid))
        except ValueError as exc:
            parser.exit(1, f"{exc}\n")


if __name__ == "__main__":
    main()
