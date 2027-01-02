import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from fastapi.testclient import TestClient

import models
from app.main import app
from app.routers import billing
from app.services.ai_service import AIError
from app.utils.security import create_access_token
from database import SessionLocal


client = TestClient(app)


def _create_user(email: str) -> str:
    with SessionLocal() as db:
        if not db.query(models.User).filter_by(email=email).first():
            db.add(models.User(email=email, password="hashed_pw_value", experience_lvl="Intermediate"))
            db.commit()
    return create_access_token(email)


def _create_founder_token(email: str, uid: str) -> str:
    with SessionLocal() as db:
        if not db.query(models.User).filter_by(email=email).first():
            db.add(models.User(email=email, password="oauth_managed", experience_lvl="Intermediate"))
            db.flush()
        if not db.get(models.FirebaseIdentity, uid):
            db.add(models.FirebaseIdentity(uid=uid, user_email=email))
        db.commit()
    return create_access_token(email, firebase_uid=uid)


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _sign(msg: bytes, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _order(email: str, plan_key: str, **overrides) -> dict:
    spec = billing.PLANS[plan_key]
    return {
        "status": "paid",
        "amount": spec["amount_minor"],
        "currency": spec["currency"],
        "notes": {"user_email": email, "plan_key": plan_key},
        **overrides,
    }


def _mock_orders(monkeypatch, orders: dict) -> None:
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_secret_abc")
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", "whsec_rzp_123")
    monkeypatch.setattr(billing, "_fetch_razorpay_order", lambda key_id, secret, order_id: orders[order_id])


def _webhook(event: str, payment: dict, created_at: int = 500):
    raw = json.dumps({"event": event, "created_at": created_at, "payload": {"payment": {"entity": payment}}}).encode()
    return client.post("/billing/webhook", content=raw, headers={"X-Razorpay-Signature": _sign(raw, "whsec_rzp_123")})


def _days_left(email: str) -> float:
    with SessionLocal() as db:
        sub = db.query(models.BillingSubscription).filter_by(user_email=email).one()
        return (sub.current_period_end - billing._utc_now()).total_seconds() / 86400


def test_order_rejects_unknown_plan_and_unauthenticated(monkeypatch):
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_secret_123")

    assert client.post("/billing/order", json={"plan_key": "pro_30d_inr"}).status_code == 401
    token = _create_user("buyer@example.com")
    assert client.post("/billing/order", json={"plan_key": "hacked_plan"}, headers=_auth(token)).status_code == 400


def test_order_uses_server_amount_and_currency(monkeypatch):
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_secret_123")

    captured = {}

    def fake_create(key_id, key_secret, amount, currency, receipt, notes):
        captured.update({"amount": amount, "currency": currency, "notes": notes})
        return {"id": "order_test_1", "amount": amount, "currency": currency}

    monkeypatch.setattr(billing, "_create_razorpay_order", fake_create)

    token = _create_user("inr-user@example.com")
    res = client.post(
        "/billing/order",
        json={"plan_key": "pro_30d_inr", "amount": 1, "currency": "USD"},
        headers=_auth(token),
    )
    assert res.status_code == 200
    body = res.json()
    assert body["order_id"] == "order_test_1"
    assert body["amount"] == 24900
    assert body["currency"] == "INR"
    assert captured["amount"] == 24900 and captured["currency"] == "INR"


def test_verify_hmac_idor_and_idempotency(monkeypatch):
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_secret_abc")
    owner_token = _create_user("payowner@example.com")
    other_token = _create_user("attacker@example.com")

    monkeypatch.setattr(
        billing,
        "_fetch_razorpay_order",
        lambda *args: {
            "id": "order_ok_1",
            "status": "paid",
            "amount": 24900,
            "currency": "INR",
            "notes": {"user_email": "payowner@example.com", "plan_key": "pro_30d_inr"},
        },
    )

    # Bad signature rejected
    bad_sig = client.post(
        "/billing/verify",
        json={
            "razorpay_order_id": "order_ok_1",
            "razorpay_payment_id": "pay_ok_1",
            "razorpay_signature": "0" * 64,
        },
        headers=_auth(owner_token),
    )
    assert bad_sig.status_code == 400

    valid_sig = _sign(b"order_ok_1|pay_ok_1", "rzp_secret_abc")

    # Different user cannot claim someone else's order (IDOR blocked)
    idor = client.post(
        "/billing/verify",
        json={
            "razorpay_order_id": "order_ok_1",
            "razorpay_payment_id": "pay_ok_1",
            "razorpay_signature": valid_sig,
        },
        headers=_auth(other_token),
    )
    assert idor.status_code == 403

    # Owner verifies and activates Pro
    ok1 = client.post(
        "/billing/verify",
        json={
            "razorpay_order_id": "order_ok_1",
            "razorpay_payment_id": "pay_ok_1",
            "razorpay_signature": valid_sig,
        },
        headers=_auth(owner_token),
    )
    assert ok1.status_code == 200 and ok1.json()["tier"] == "pro"
    first_end = ok1.json()["current_period_end"]

    # Second call (retry / double submit) is idempotent — does NOT double duration!
    ok2 = client.post(
        "/billing/verify",
        json={
            "razorpay_order_id": "order_ok_1",
            "razorpay_payment_id": "pay_ok_1",
            "razorpay_signature": valid_sig,
        },
        headers=_auth(owner_token),
    )
    assert ok2.status_code == 200 and ok2.json()["current_period_end"] == first_end


def test_webhook_signature_and_idempotency(monkeypatch):
    _mock_orders(monkeypatch, {"order_wh_1": _order("whuser@example.com", "pro_30d_usd")})
    _create_user("whuser@example.com")

    assert client.post("/billing/webhook", content=b"{}").status_code == 400
    assert client.post("/billing/webhook", content=b"{}", headers={"X-Razorpay-Signature": "bad"}).status_code == 400

    raw = json.dumps({
        "event": "payment.captured",
        "created_at": 500,
        "payload": {"payment": {"entity": {
            "id": "pay_wh_1", "order_id": "order_wh_1", "amount": 900,
        }}},
    }).encode("utf-8")
    sig = _sign(raw, "whsec_rzp_123")

    r1 = client.post("/billing/webhook", content=raw, headers={"X-Razorpay-Signature": sig})
    assert r1.status_code == 200 and r1.json()["outcome"] == "applied"

    r_dup = client.post("/billing/webhook", content=raw, headers={"X-Razorpay-Signature": sig})
    assert r_dup.status_code == 200 and r_dup.json()["duplicate"] is True

    token = create_access_token("whuser@example.com")
    assert client.get("/billing/me", headers=_auth(token)).json()["tier"] == "pro"


def test_sponsored_slot_validation_filtering_and_founder_toggle(monkeypatch):
    monkeypatch.setenv("BILLING_ENABLED", "true")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_secret_123")
    monkeypatch.setenv("FOUNDER_EMAILS", "founder@example.com")
    _create_user("sponsor@example.com")
    founder_token = _create_founder_token("founder@example.com", "uid-founder-sp")
    user_token = create_access_token("sponsor@example.com")

    bad = client.post(
        "/billing/sponsored-order",
        json={"repo_name": "evil;rm -rf /", "tagline": "x"},
        headers=_auth(user_token),
    )
    assert bad.status_code == 400

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    with SessionLocal() as db:
        active_slot = models.SponsoredRepoSlot(
            repo_name="tiangolo/fastapi",
            owner_email="sponsor@example.com",
            tagline="High-performance Python APIs",
            provider_ref_id="pay_sp_1",
            status="active",
            expires_at=now + timedelta(days=20),
        )
        expired_slot = models.SponsoredRepoSlot(
            repo_name="old/repo",
            owner_email="sponsor@example.com",
            tagline="Expired",
            provider_ref_id="pay_sp_2",
            status="active",
            expires_at=now - timedelta(days=1),
        )
        db.add_all([active_slot, expired_slot])
        db.commit()
        active_id = active_slot.id

    assert [r["repo_name"] for r in client.get("/repos/sponsored").json()] == ["tiangolo/fastapi"]
    assert client.post(f"/admin/sponsored/{active_id}/visibility", json={"is_hidden": True}, headers=_auth(user_token)).status_code == 403
    assert client.post(f"/admin/sponsored/{active_id}/visibility", json={"is_hidden": True}, headers=_auth(founder_token)).status_code == 200
    assert client.get("/repos/sponsored").json() == []


def test_quota_atomic_consume_refund_and_byok_bypass(monkeypatch):
    monkeypatch.setenv("BILLING_ENABLED", "true")
    free_token = _create_user("free@example.com")
    pro_email = "pro-quota@example.com"
    _create_user(pro_email)

    with SessionLocal() as db:
        assert billing.consume_managed_quota(db, "free@example.com") == (False, "plan_required")
        db.add(models.BillingSubscription(
            user_email=pro_email,
            plan_key="pro_30d_inr",
            status="active",
            current_period_end=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=10),
        ))
        db.commit()

        assert billing.consume_managed_quota(db, pro_email) == (True, "")
        billing.refund_managed_quota(db, pro_email)
        period = billing._current_period_ym()
        assert db.get(models.UsageQuota, (pro_email, period)).used == 0

        db.get(models.UsageQuota, (pro_email, period)).used = billing.PRO_MONTHLY_QUOTA
        db.commit()
        assert billing.consume_managed_quota(db, pro_email) == (False, "quota_exhausted")

    r_free = client.post(
        "/nova/ask",
        json={
            "repo_name": "tiangolo/fastapi",
            "issues_context": [{"number": 1, "title": "Test", "state": "open", "labels": []}],
            "messages": [{"role": "user", "content": "Help"}],
        },
        headers=_auth(free_token),
    )
    assert r_free.status_code == 402 and r_free.json()["detail"]["ai_error"] == "plan_required"

    async def fake_run_agent(*args, **kwargs):
        raise AIError("invalid_key")

    monkeypatch.setattr("app.routers.ask_nova.run_agent", fake_run_agent)
    r_byok = client.post(
        "/nova/ask",
        json={
            "repo_name": "tiangolo/fastapi",
            "issues_context": [{"number": 1, "title": "Test", "state": "open", "labels": []}],
            "messages": [{"role": "user", "content": "Help"}],
        },
        headers={**_auth(free_token), "X-AI-Provider": "groq", "X-AI-Key": "gsk_test123456"},
    )
    assert r_byok.status_code == 502


def test_founder_growth_metrics_reports_mrr(monkeypatch):
    monkeypatch.setenv("FOUNDER_EMAILS", "founder-mrr@example.com")
    founder_token = _create_founder_token("founder-mrr@example.com", "uid-founder-mrr")
    _create_user("payer@example.com")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    with SessionLocal() as db:
        db.add(models.BillingSubscription(
            user_email="payer@example.com",
            plan_key="pro_30d_usd",
            status="active",
            current_period_end=now + timedelta(days=20),
        ))
        db.add(models.SponsoredRepoSlot(
            repo_name="pallets/flask",
            owner_email="payer@example.com",
            tagline="Python web microframework",
            provider_ref_id="pay_mrr_sp",
            status="active",
            expires_at=now + timedelta(days=20),
        ))
        db.commit()

    res = client.get("/admin/growth-metrics", headers=_auth(founder_token))
    assert res.status_code == 200
    body = res.json()
    assert body["active_pro_users"] == 1
    assert body["active_sponsored_slots"] == 1
    assert body["estimated_mrr_usd"] == 108.0


def test_plans_detects_currency_from_geo_headers():
    r_in = client.get("/billing/plans", headers={"CF-IPCountry": "in"})
    assert r_in.status_code == 200
    assert r_in.json()["detected_country"] == "IN"
    assert r_in.json()["default_currency"] == "INR"

    r_us = client.get("/billing/plans", headers={"X-Vercel-IP-Country": "US"})
    assert r_us.status_code == 200
    assert r_us.json()["detected_country"] == "US"
    assert r_us.json()["default_currency"] == "USD"

    r_local = client.get("/billing/plans")
    assert r_local.status_code == 200
    assert r_local.json()["detected_country"] is None
    assert r_local.json()["default_currency"] is None

    r_invalid = client.get("/billing/plans", headers={"CF-IPCountry": "XX"})
    assert r_invalid.status_code == 200
    assert r_invalid.json()["detected_country"] is None
    assert r_invalid.json()["default_currency"] is None


def test_webhook_ignores_browser_notes_and_mismatched_amounts(monkeypatch):
    _create_user("cheap@example.com")
    _create_user("victim@example.com")
    _mock_orders(monkeypatch, {
        "order_cheap": _order("cheap@example.com", "pro_30d_inr"),
        "order_tampered": _order("victim@example.com", "pro_1y_inr", amount=24900),
        "order_foreign": {"status": "paid", "amount": 100, "currency": "INR", "notes": []},
    })
    forged = {"user_email": "victim@example.com", "plan_key": "pro_1y_inr"}

    res = _webhook("payment.captured", {"id": "pay_f1", "order_id": "order_cheap", "amount": 24900, "notes": forged})
    assert res.json()["outcome"] == "applied"
    assert 29 < _days_left("cheap@example.com") <= 30

    for payment in (
        {"id": "pay_f2", "order_id": "order_tampered", "amount": 24900},
        {"id": "pay_f3", "order_id": "order_cheap", "amount": 100},
        {"id": "pay_f4", "order_id": "order_foreign", "amount": 100, "notes": forged},
        {"id": "pay_f5", "amount": 219900, "notes": forged},
        {"id": "pay_f6", "order_id": "../payments", "amount": 219900, "notes": forged},
    ):
        assert _webhook("payment.captured", payment).json()["outcome"] == "ignored"
    with SessionLocal() as db:
        assert db.query(models.BillingSubscription).filter_by(user_email="victim@example.com").first() is None


def test_webhook_retries_when_order_lookup_fails(monkeypatch):
    _create_user("retry@example.com")
    _mock_orders(monkeypatch, {"order_retry": _order("retry@example.com", "pro_30d_inr")})
    working = billing._fetch_razorpay_order

    def unavailable(*args):
        raise HTTPException(status_code=502, detail="down")

    payment = {"id": "pay_r1", "order_id": "order_retry", "amount": 24900}
    monkeypatch.setattr(billing, "_fetch_razorpay_order", unavailable)
    assert _webhook("payment.captured", payment).status_code == 502
    monkeypatch.setattr(billing, "_fetch_razorpay_order", working)
    assert _webhook("payment.captured", payment).json()["outcome"] == "applied"


def test_late_webhook_still_stacks_paid_pass(monkeypatch):
    _create_user("late@example.com")
    _mock_orders(monkeypatch, {"order_late": _order("late@example.com", "pro_30d_inr")})
    for pay_id, created in (("pay_new", 900), ("pay_old", 100)):
        res = _webhook("payment.captured", {"id": pay_id, "order_id": "order_late", "amount": 24900}, created)
        assert res.json()["outcome"] == "applied"
    assert 59 < _days_left("late@example.com") <= 60


def test_verify_waits_for_capture(monkeypatch):
    token = _create_user("wait@example.com")
    order = _order("wait@example.com", "pro_30d_inr", status="attempted")
    _mock_orders(monkeypatch, {"order_wait": order})
    body = {
        "razorpay_order_id": "order_wait",
        "razorpay_payment_id": "pay_wait",
        "razorpay_signature": _sign(b"order_wait|pay_wait", "rzp_secret_abc"),
    }
    pending = client.post("/billing/verify", json=body, headers=_auth(token)).json()
    assert pending["verified"] is False and pending["tier"] == "free"
    order["status"] = "paid"
    paid = client.post("/billing/verify", json=body, headers=_auth(token)).json()
    assert paid["verified"] is True and paid["tier"] == "pro"


def test_refund_removes_only_its_own_pass_once(monkeypatch):
    _create_user("refund@example.com")
    sponsor = _order("refund@example.com", "sponsor_30d_usd")
    sponsor["notes"]["repo_name"] = "pallets/flask"
    _mock_orders(monkeypatch, {"order_ref": _order("refund@example.com", "pro_30d_inr"), "order_sp": sponsor})

    def refund(pay_id, order_id="order_ref", status="full"):
        return _webhook("refund.processed", {"id": pay_id, "order_id": order_id, "refund_status": status}).json()["outcome"]

    for pay_id in ("pay_a", "pay_b"):
        _webhook("payment.captured", {"id": pay_id, "order_id": "order_ref", "amount": 24900})
    assert refund("pay_a", status="partial") == "manual_review"
    assert 59 < _days_left("refund@example.com") <= 60
    assert refund("pay_a") == "applied"
    assert refund("pay_a") == "duplicate"
    assert 29 < _days_left("refund@example.com") <= 30
    assert refund("pay_b") == "applied"
    token = create_access_token("refund@example.com")
    assert client.get("/billing/me", headers=_auth(token)).json()["tier"] == "free"

    # A refund delivered before its payment event blocks the later grant.
    assert refund("pay_c") == "applied"
    late = _webhook("payment.captured", {"id": "pay_c", "order_id": "order_ref", "amount": 24900})
    assert late.json()["outcome"] == "duplicate"

    _webhook("payment.captured", {"id": "pay_sp", "order_id": "order_sp", "amount": 9900})
    assert [r["repo_name"] for r in client.get("/repos/sponsored").json()] == ["pallets/flask"]
    assert refund("pay_sp", "order_sp") == "applied"
    assert client.get("/repos/sponsored").json() == []


def test_refund_of_elapsed_pass_leaves_newer_pass_alone(monkeypatch):
    _create_user("elapsed@example.com")
    _mock_orders(monkeypatch, {"order_el": _order("elapsed@example.com", "pro_30d_inr")})
    for pay_id in ("pay_old", "pay_new"):
        _webhook("payment.captured", {"id": pay_id, "order_id": "order_el", "amount": 24900})
    with SessionLocal() as db:
        db.get(models.PaymentEvent, "pay:pay_old").created_at = billing._utc_now() - timedelta(days=40)
        db.commit()
    before = _days_left("elapsed@example.com")
    res = _webhook("refund.processed", {"id": "pay_old", "order_id": "order_el", "refund_status": "full"})
    assert res.json()["outcome"] == "manual_review"
    assert abs(_days_left("elapsed@example.com") - before) < 0.01
