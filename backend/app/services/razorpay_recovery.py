"""Recover only TDF-issued plan orders. Never identify learners by payer details."""

import hashlib
import hmac
import json
import re
import time

from app.services.coupon_service import PLAN_CATALOG


class RetryRecovery(Exception):
    """A signed event could not be reconciled with current provider state."""


def order_tag(secret, user_id, notes, amount):
    # Domain-separated from webhook signing. No new learner identifiers in notes.
    fields = [
        str(user_id),
        notes["customer_email"],
        notes["billing_interval"],
        notes.get("coupon_code") or "",
        notes["tdf_original"],
        amount,
        "INR",
    ]
    message = b"tdf-order-v1\0" + json.dumps(fields, separators=(",", ":")).encode()
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def recover_capture(event, secret, provider, auth, access):
    if event.get("event") != "payment.captured":
        return "ignored"
    try:
        entity = event["payload"]["payment"]["entity"]
        pid, oid = entity["id"], entity.get("order_id")
    except (KeyError, TypeError, AttributeError):
        raise RetryRecovery() from None
    if not oid:
        return "ignored"
    if not (
        isinstance(pid, str)
        and re.fullmatch(r"pay_[a-zA-Z0-9]+", pid)
        and isinstance(oid, str)
        and re.fullmatch(r"order_[a-zA-Z0-9]+", oid)
    ):
        raise RetryRecovery()
    order = provider.fetch_order(oid, timeout=1.5)
    notes = order.get("notes")
    if not isinstance(notes, dict) or not notes.get("tdf_recovery"):
        return "ignored"  # Includes historical and non-app orders.
    if notes.get("source") != "the-data-foundry-premium":
        return "ignored"
    if not (
        type(event.get("created_at")) is int
        and -300 <= time.time() - event["created_at"] <= 48 * 3600
        and order.get("amount") == entity.get("amount")
        and entity.get("currency") == "INR"
        and entity.get("status") == "captured"
    ):
        raise RetryRecovery()
    account_id = auth.recovery_account_id(notes.get("customer_email"))
    payment = provider.fetch_payment(pid, timeout=1.5)
    if payment.get("status") == "refunded" or payment.get("amount_refunded", 0) > 0:
        return "refund_review"
    apply_capture(secret, access, order, payment, account_id, oid, pid)
    return "processed"


def apply_capture(secret, access, order, payment, account_id, oid, pid):
    """Both signed delivery channels must bind to the same account and purchase."""
    notes = order["notes"]
    term = notes.get("billing_interval")
    email = notes.get("customer_email")
    original = notes.get("tdf_original")
    amount = order.get("amount")
    if not (
        secret
        and notes.get("source") == "the-data-foundry-premium"
        and term in PLAN_CATALOG
        and isinstance(email, str)
        and email
        and isinstance(original, str)
        and original.isdecimal()
        and type(amount) is int
        and 0 < amount <= int(original) * 100
        and amount % 100 == 0
        and order.get("id") == oid
        and order.get("status") == "paid"
        and order.get("amount_paid") == amount
        and order.get("amount_due") == 0
        and order.get("currency") == "INR"
    ):
        raise RetryRecovery()
    if not account_id or not hmac.compare_digest(
        notes["tdf_recovery"], order_tag(secret, account_id, notes, amount)
    ):
        raise RetryRecovery()
    if not (
        payment.get("id") == pid
        and payment.get("order_id") == oid
        and payment.get("status") == "captured"
        and payment.get("captured") is True
        and payment.get("amount") == amount
        and payment.get("currency") == "INR"
        and payment.get("amount_refunded") == 0
        and not payment.get("refund_status")
        and access.postgres_url
    ):
        raise RetryRecovery()
    # Honour the signed checkout quote even if the coupon has since expired.
    return access.grant_manual_access(
        email=email,
        plan_label=PLAN_CATALOG[term]["plan_label"],
        billing_interval=term,
        amount_inr=amount // 100,
        original_amount_inr=int(original),
        discount_amount_inr=int(original) - amount // 100,
        coupon_code=notes.get("coupon_code") or None,
        payment_reference=pid,
        payment_provider="razorpay",
        provider_order_id=oid,
        provider_payment_id=pid,
        recovery_account_id=account_id,
    )
