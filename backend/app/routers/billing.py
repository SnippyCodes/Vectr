import hashlib
import hmac
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

import app.schemas as schemas
import models
from app.limiter import limiter
from app.utils.repo_analyzer import validate_repo_name
from app.utils.security import get_current_user
from database import get_db

logger = logging.getLogger("vectr.billing")

routes = APIRouter(prefix="/billing", tags=["Billing"])

RAZORPAY_API_BASE = "https://api.razorpay.com/v1"
PRO_MONTHLY_QUOTA = 250
SPONSOR_MONTHLY_USD = 99.0

# Allowlisted server-side plan registry (amounts in minor units: paise for INR, cents for USD).
# Client NEVER supplies amount, currency, or duration.
PLANS = {
    "pro_30d_inr": {
        "label": "Vectr Pro — 30-Day Pass",
        "currency": "INR",
        "amount_minor": 24900,  # ₹249.00
        "display_price": "₹249 / 30d",
        "interval": "30 days",
        "tier": "pro",
        "quota_runs": PRO_MONTHLY_QUOTA,
        "duration_days": 30,
        "mrr_usd": 3.0,
    },
    "pro_1y_inr": {
        "label": "Vectr Pro — 1-Year Pass",
        "currency": "INR",
        "amount_minor": 219900,  # ₹2,199.00
        "display_price": "₹2,199 / yr",
        "interval": "1 year",
        "tier": "pro",
        "quota_runs": PRO_MONTHLY_QUOTA,
        "duration_days": 365,
        "mrr_usd": round(26.0 / 12.0, 2),
    },
    "pro_30d_usd": {
        "label": "Vectr Pro — 30-Day Pass",
        "currency": "USD",
        "amount_minor": 900,  # $9.00
        "display_price": "$9 / 30d",
        "interval": "30 days",
        "tier": "pro",
        "quota_runs": PRO_MONTHLY_QUOTA,
        "duration_days": 30,
        "mrr_usd": 9.0,
    },
    "pro_1y_usd": {
        "label": "Vectr Pro — 1-Year Pass",
        "currency": "USD",
        "amount_minor": 7900,  # $79.00
        "display_price": "$79 / yr",
        "interval": "1 year",
        "tier": "pro",
        "quota_runs": PRO_MONTHLY_QUOTA,
        "duration_days": 365,
        "mrr_usd": round(79.0 / 12.0, 2),
    },
    "supporter_inr": {
        "label": "Community Supporter",
        "currency": "INR",
        "amount_minor": 41900,  # ₹419.00
        "display_price": "₹419 one-time",
        "interval": "once",
        "tier": "supporter",
        "quota_runs": 0,
        "duration_days": 0,
        "mrr_usd": 0.0,
    },
    "supporter_usd": {
        "label": "Community Supporter",
        "currency": "USD",
        "amount_minor": 500,  # $5.00
        "display_price": "$5 one-time",
        "interval": "once",
        "tier": "supporter",
        "quota_runs": 0,
        "duration_days": 0,
        "mrr_usd": 0.0,
    },
    "sponsor_30d_usd": {
        "label": "Sponsored Repository Slot (30 Days)",
        "currency": "USD",
        "amount_minor": 9900,  # $99.00
        "display_price": "$99 / 30d",
        "interval": "30 days",
        "tier": "sponsor",
        "quota_runs": 0,
        "duration_days": 30,
        "mrr_usd": SPONSOR_MONTHLY_USD,
    },
}


PRO_PLAN_KEYS = ("pro_30d_inr", "pro_1y_inr", "pro_30d_usd", "pro_1y_usd")


def billing_enabled() -> bool:
    return os.getenv("BILLING_ENABLED", "false").strip().lower() == "true"


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _current_period_ym() -> str:
    return _utc_now().strftime("%Y-%m")


def _mask_email(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()[:12]


def _razorpay_creds() -> tuple[str, str]:
    key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
    key_secret = os.getenv("RAZORPAY_KEY_SECRET", "").strip()
    if not key_id or not key_secret:
        logger.error("billing_misconfigured missing=RAZORPAY_KEY_ID_OR_SECRET")
        raise HTTPException(status_code=503, detail="Billing is not configured right now.")
    return key_id, key_secret


def _is_pro_active(sub: Optional[models.BillingSubscription]) -> bool:
    if not sub or sub.plan_key not in PRO_PLAN_KEYS or sub.status not in ("active", "trialing"):
        return False
    if sub.current_period_end and sub.current_period_end < _utc_now():
        return False
    return True


def _verify_payment_hmac(order_id: str, payment_id: str, signature: str, key_secret: str) -> bool:
    expected = hmac.new(
        key_secret.encode("utf-8"),
        f"{order_id}|{payment_id}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)


def _verify_webhook_hmac(raw_body: bytes, signature: str, webhook_secret: str) -> bool:
    expected = hmac.new(webhook_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def _create_razorpay_order(key_id: str, key_secret: str, amount: int, currency: str, receipt: str, notes: dict) -> dict:
    try:
        res = httpx.post(
            f"{RAZORPAY_API_BASE}/orders",
            auth=(key_id, key_secret),
            json={"amount": amount, "currency": currency, "receipt": receipt[:40], "notes": notes},
            timeout=httpx.Timeout(15.0, connect=5.0),
        )
        if res.status_code not in (200, 201):
            logger.warning("razorpay_order_rejected status=%s", res.status_code)
            raise HTTPException(status_code=502, detail="Could not create payment order. Please retry.")
        return res.json()
    except httpx.HTTPError as exc:
        logger.warning("razorpay_order_error err=%s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Payment provider unavailable. Please retry.") from exc


def _fetch_razorpay_order(key_id: str, key_secret: str, order_id: str) -> dict:
    try:
        res = httpx.get(
            f"{RAZORPAY_API_BASE}/orders/{order_id}",
            auth=(key_id, key_secret),
            timeout=httpx.Timeout(15.0, connect=5.0),
        )
        if res.status_code != 200:
            raise HTTPException(status_code=502, detail="Could not verify order with Razorpay.")
        return res.json()
    except httpx.HTTPError as exc:
        logger.warning("razorpay_fetch_order_error err=%s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Payment provider unavailable. Please retry.") from exc


def _activate_paid_order(
    db: Session,
    *,
    event_id: str,
    event_type: str,
    payment_ref: str,
    user_email: str,
    plan_key: str,
    notes: dict,
    event_created: int = 0,
) -> tuple[str, Optional[models.BillingSubscription]]:
    """Idempotently record a verified Razorpay payment and grant entitlement."""
    try:
        db.add(models.PaymentEvent(event_id=event_id, event_type=event_type, outcome="pending", created_at=_utc_now()))
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.query(models.BillingSubscription).filter(
            func.lower(models.BillingSubscription.user_email) == user_email.lower()
        ).first()
        return "duplicate", existing

    spec = PLANS.get(plan_key)
    user = db.query(models.User).filter(func.lower(models.User.email) == user_email.lower()).first()
    if not spec or not user:
        row = db.get(models.PaymentEvent, event_id)
        if row:
            row.outcome = "ignored"
        db.commit()
        return "ignored", None

    if plan_key == "sponsor_30d_usd":
        try:
            safe_repo = validate_repo_name(notes.get("repo_name", ""))
        except ValueError:
            row = db.get(models.PaymentEvent, event_id)
            if row:
                row.outcome = "ignored"
            db.commit()
            return "ignored", None
        slot = db.query(models.SponsoredRepoSlot).filter_by(provider_ref_id=payment_ref).first()
        exp = _utc_now() + timedelta(days=spec["duration_days"])
        if not slot:
            db.add(models.SponsoredRepoSlot(
                repo_name=safe_repo,
                owner_email=user.email,
                tagline=(notes.get("tagline") or "")[:160],
                provider_ref_id=payment_ref,
                status="active",
                expires_at=exp,
                last_event_created=event_created,
            ))
        row = db.get(models.PaymentEvent, event_id)
        if row:
            row.outcome = "applied"
        db.commit()
        sub = db.query(models.BillingSubscription).filter_by(user_email=user.email).first()
        return "applied", sub

    sub = db.query(models.BillingSubscription).filter_by(user_email=user.email).first()
    if not sub:
        sub = models.BillingSubscription(user_email=user.email)
        db.add(sub)

    if plan_key not in ("supporter_inr", "supporter_usd"):
        if event_created and event_created < (sub.last_event_created or 0):
            row = db.get(models.PaymentEvent, event_id)
            if row:
                row.outcome = "stale"
            db.commit()
            return "stale", sub
        base_end = sub.current_period_end if (sub.current_period_end and sub.current_period_end > _utc_now()) else _utc_now()
        sub.plan_key = plan_key
        sub.status = "active"
        sub.provider_ref_id = payment_ref
        sub.cancel_at_period_end = False
        sub.current_period_end = base_end + timedelta(days=spec["duration_days"])
        if event_created:
            sub.last_event_created = event_created

    row = db.get(models.PaymentEvent, event_id)
    if row:
        row.outcome = "applied"
    db.commit()
    db.refresh(sub)
    return "applied", sub


def consume_managed_quota(db: Session, user_email: str) -> tuple[bool, str]:
    """Atomically consume 1 managed AI run for an active Pro user.

    Callers must invoke refund_managed_quota on AIError.
    """
    clean_email = user_email.strip().lower()
    sub = db.query(models.BillingSubscription).filter(
        func.lower(models.BillingSubscription.user_email) == clean_email
    ).first()
    if not _is_pro_active(sub):
        return False, "plan_required"

    period = _current_period_ym()
    if not db.get(models.UsageQuota, (sub.user_email, period)):
        try:
            db.add(models.UsageQuota(user_email=sub.user_email, period_ym=period, used=0))
            db.commit()
        except IntegrityError:
            db.rollback()

    res = db.execute(
        update(models.UsageQuota)
        .where(
            models.UsageQuota.user_email == sub.user_email,
            models.UsageQuota.period_ym == period,
            models.UsageQuota.used < PRO_MONTHLY_QUOTA,
        )
        .values(used=models.UsageQuota.used + 1)
    )
    db.commit()
    if res.rowcount != 1:
        return False, "quota_exhausted"
    return True, ""


def refund_managed_quota(db: Session, user_email: str) -> None:
    clean_email = user_email.strip().lower()
    user = db.query(models.User.email).filter(func.lower(models.User.email) == clean_email).first()
    if not user:
        return
    period = _current_period_ym()
    db.execute(
        update(models.UsageQuota)
        .where(
            models.UsageQuota.user_email == user[0],
            models.UsageQuota.period_ym == period,
            models.UsageQuota.used > 0,
        )
        .values(used=models.UsageQuota.used - 1)
    )
    db.commit()


_GEO_COUNTRY_HEADERS = (
    "cf-ipcountry",
    "x-vercel-ip-country",
    "x-azure-clientcountry",
    "cloudfront-viewer-country",
    "fastly-client-country",
    "x-country-code",
)


def _detect_country(request: Request) -> Optional[str]:
    for header in _GEO_COUNTRY_HEADERS:
        raw = (request.headers.get(header) or "").strip().upper()
        if len(raw) == 2 and raw.isalpha() and raw not in ("XX", "T1"):
            return raw
    return None


@routes.get("/plans", response_model=schemas.BillingPlansResponse)
def list_plans(request: Request):
    country = _detect_country(request)
    default_currency = ("INR" if country == "IN" else "USD") if country else None
    return schemas.BillingPlansResponse(
        billing_enabled=billing_enabled(),
        provider="razorpay",
        key_id=os.getenv("RAZORPAY_KEY_ID", "").strip() or None,
        pro_monthly_quota=PRO_MONTHLY_QUOTA,
        detected_country=country,
        default_currency=default_currency,
        plans=[
            schemas.BillingPlanItem(
                plan_key=k,
                label=v["label"],
                currency=v["currency"],
                amount_minor=v["amount_minor"],
                display_price=v["display_price"],
                interval=v["interval"],
                quota_runs=v["quota_runs"],
            )
            for k, v in PLANS.items()
        ],
    )


@routes.get("/me", response_model=schemas.BillingMeResponse)
def get_my_billing(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = db.query(models.BillingSubscription).filter_by(user_email=current_user.email).first()
    pro_active = _is_pro_active(sub)
    quota = db.get(models.UsageQuota, (current_user.email, _current_period_ym()))
    slots = (
        db.query(models.SponsoredRepoSlot)
        .filter_by(owner_email=current_user.email)
        .order_by(models.SponsoredRepoSlot.expires_at.desc())
        .all()
    )
    return schemas.BillingMeResponse(
        billing_enabled=billing_enabled(),
        provider="razorpay",
        tier="pro" if pro_active else "free",
        plan_key=sub.plan_key if sub else "free",
        status=sub.status if sub else "free",
        cancel_at_period_end=bool(sub.cancel_at_period_end) if sub else False,
        current_period_end=sub.current_period_end.isoformat() if sub and sub.current_period_end else None,
        quota_used=quota.used if quota else 0,
        quota_limit=PRO_MONTHLY_QUOTA if pro_active else 0,
        sponsored_slots=[
            schemas.SponsoredRepoItem(
                id=s.id,
                repo_name=s.repo_name,
                tagline=s.tagline,
                expires_at=s.expires_at.isoformat(),
                is_hidden=bool(s.is_hidden),
            )
            for s in slots
        ],
    )


@routes.post("/order", response_model=schemas.RazorpayOrderResponse)
@limiter.limit("10/minute")
def create_order(
    request: Request,
    payload: schemas.BillingOrderRequest,
    current_user: models.User = Depends(get_current_user),
):
    if not billing_enabled():
        raise HTTPException(status_code=503, detail="Billing is not enabled yet.")
    if payload.plan_key == "sponsor_30d_usd":
        raise HTTPException(status_code=400, detail="Use /billing/sponsored-order for sponsored repositories.")
    spec = PLANS.get(payload.plan_key)
    if not spec:
        raise HTTPException(status_code=400, detail="Selected plan is unavailable.")
    key_id, key_secret = _razorpay_creds()
    receipt = f"v_{_mask_email(current_user.email)}_{int(datetime.now(timezone.utc).timestamp())}"
    order = _create_razorpay_order(
        key_id,
        key_secret,
        spec["amount_minor"],
        spec["currency"],
        receipt,
        {"user_email": current_user.email, "plan_key": payload.plan_key},
    )
    return schemas.RazorpayOrderResponse(
        key_id=key_id,
        order_id=order["id"],
        amount=int(order["amount"]),
        currency=order["currency"],
        plan_key=payload.plan_key,
        label=spec["label"],
        prefill_email=current_user.email,
    )


@routes.post("/sponsored-order", response_model=schemas.RazorpayOrderResponse)
@limiter.limit("6/minute")
def create_sponsored_order(
    request: Request,
    payload: schemas.SponsoredOrderRequest,
    current_user: models.User = Depends(get_current_user),
):
    if not billing_enabled():
        raise HTTPException(status_code=503, detail="Billing is not enabled yet.")
    try:
        safe_repo = validate_repo_name(payload.repo_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    spec = PLANS["sponsor_30d_usd"]
    key_id, key_secret = _razorpay_creds()
    receipt = f"sp_{_mask_email(current_user.email)}_{int(datetime.now(timezone.utc).timestamp())}"
    order = _create_razorpay_order(
        key_id,
        key_secret,
        spec["amount_minor"],
        spec["currency"],
        receipt,
        {
            "user_email": current_user.email,
            "plan_key": "sponsor_30d_usd",
            "repo_name": safe_repo,
            "tagline": (payload.tagline or "").strip()[:160],
        },
    )
    return schemas.RazorpayOrderResponse(
        key_id=key_id,
        order_id=order["id"],
        amount=int(order["amount"]),
        currency=order["currency"],
        plan_key="sponsor_30d_usd",
        label=spec["label"],
        prefill_email=current_user.email,
    )


@routes.post("/verify", response_model=schemas.RazorpayVerifyResponse)
@limiter.limit("15/minute")
def verify_payment(
    request: Request,
    payload: schemas.RazorpayVerifyRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not billing_enabled():
        raise HTTPException(status_code=503, detail="Billing is not enabled yet.")
    key_id, key_secret = _razorpay_creds()
    if not _verify_payment_hmac(
        payload.razorpay_order_id,
        payload.razorpay_payment_id,
        payload.razorpay_signature,
        key_secret,
    ):
        logger.warning("razorpay_invalid_verify_sig user=%s", _mask_email(current_user.email))
        raise HTTPException(status_code=400, detail="Invalid payment signature.")

    order = _fetch_razorpay_order(key_id, key_secret, payload.razorpay_order_id)
    notes = order.get("notes") or {}
    owner_email = (notes.get("user_email") or "").strip().lower()
    if owner_email != current_user.email.strip().lower():
        raise HTTPException(status_code=403, detail="Payment order does not belong to this account.")
    plan_key = notes.get("plan_key", "")
    spec = PLANS.get(plan_key)
    if not spec or int(order.get("amount", -1)) != spec["amount_minor"] or order.get("currency") != spec["currency"]:
        raise HTTPException(status_code=400, detail="Order details mismatch.")

    _, sub = _activate_paid_order(
        db,
        event_id=f"pay:{payload.razorpay_payment_id}",
        event_type="checkout.verified",
        payment_ref=payload.razorpay_payment_id,
        user_email=current_user.email,
        plan_key=plan_key,
        notes=notes,
        event_created=int(datetime.now(timezone.utc).timestamp()),
    )
    pro_active = _is_pro_active(sub)
    return schemas.RazorpayVerifyResponse(
        verified=True,
        tier="pro" if pro_active else "free",
        plan_key=sub.plan_key if sub else plan_key,
        current_period_end=sub.current_period_end.isoformat() if sub and sub.current_period_end else None,
    )


@routes.post("/webhook")
async def razorpay_webhook(request: Request, db: Session = Depends(get_db)):
    webhook_secret = os.getenv("RAZORPAY_WEBHOOK_SECRET", "").strip()
    if not webhook_secret:
        logger.error("billing_misconfigured missing=RAZORPAY_WEBHOOK_SECRET")
        raise HTTPException(status_code=503, detail="Webhook secret is not configured.")
    sig_header = request.headers.get("x-razorpay-signature")
    if not sig_header:
        raise HTTPException(status_code=400, detail="Missing X-Razorpay-Signature header.")

    raw_body = await request.body()
    if not _verify_webhook_hmac(raw_body, sig_header, webhook_secret):
        logger.warning("razorpay_webhook_invalid_sig ip=%s", request.client.host if request.client else "unknown")
        raise HTTPException(status_code=400, detail="Invalid Razorpay signature.")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Malformed webhook JSON.") from exc

    event_type = event.get("event", "")
    if event_type not in ("payment.captured", "order.paid"):
        return {"received": True, "outcome": "ignored"}

    pay_entity = (((event.get("payload") or {}).get("payment") or {}).get("entity") or {})
    payment_id = pay_entity.get("id") or ""
    notes = pay_entity.get("notes") or {}
    user_email = (notes.get("user_email") or "").strip().lower()
    plan_key = notes.get("plan_key", "")
    if not payment_id or not user_email or plan_key not in PLANS:
        return {"received": True, "outcome": "ignored"}

    # Use same `pay:{payment_id}` idempotency key as /billing/verify so verify+webhook never double-extend!
    try:
        outcome, _ = _activate_paid_order(
            db,
            event_id=f"pay:{payment_id}",
            event_type=event_type,
            payment_ref=payment_id,
            user_email=user_email,
            plan_key=plan_key,
            notes=notes,
            event_created=int(event.get("created_at") or 0),
        )
    except SQLAlchemyError as exc:
        db.rollback()
        logger.error("razorpay_webhook_db_error payment_id=%s err=%s", payment_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Database error processing webhook.") from exc

    logger.info("razorpay_webhook_processed payment_id=%s type=%s outcome=%s", payment_id, event_type, outcome)
    return {"received": True, "outcome": outcome, "duplicate": outcome == "duplicate"}
