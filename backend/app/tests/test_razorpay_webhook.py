"""No provider calls. Optional race test creates its own disposable PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import hmac
import json
import time
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from app.api.routes import premium as routes
from app.services.auth_service import AuthService
from app.services.premium_access_service import PremiumAccessService

BASE = "/api/v1/premium/razorpay/"
SECRET = "offline-fixture-only"
EMAIL = "learner@example.invalid"


@pytest.fixture
def flow(monkeypatch):
    api = FastAPI()
    api.include_router(routes.router)
    client = TestClient(api)
    monkeypatch.setattr(routes.settings, "razorpay_webhook_secret", SECRET)
    auth = Mock()
    auth.get_profile.return_value = SimpleNamespace(id="u1", email=EMAIL)
    auth.recovery_account_id.return_value = "u1"
    service = Mock(key_id="fixture")
    access = Mock(postgres_url="local")
    for name, obj in [
        ("auth_service", auth),
        ("razorpay_service", service),
        ("premium_access_service", access),
    ]:
        monkeypatch.setattr(routes, name, obj)
    order = dict(id="order_A1", status="paid", amount_due=0, currency="INR")

    def create(**kw):
        order.update(
            notes=kw["notes"], amount=kw["amount_paise"], amount_paid=kw["amount_paise"]
        )
        return order

    service.create_order.side_effect = create
    service.fetch_order.return_value = order
    payment = dict(
        id="pay_P1",
        order_id=order["id"],
        captured=True,
        status="captured",
        currency="INR",
        amount_refunded=0,
        email="payer@example.invalid",
    )
    service.fetch_payment.return_value = payment

    def start(term):
        r = client.post(
            BASE + "create-order",
            headers={"Authorization": "Bearer demo"},
            json={"billing_interval": term},
        )
        assert r.status_code == 200
        payment["amount"] = r.json()["amount"]

    start("monthly")
    event = dict(
        event="payment.captured",
        created_at=int(time.time()),
        payload={"payment": {"entity": payment.copy()}},
    )

    def send(body=None, sig=None):
        raw = json.dumps(event).encode() if body is None else body
        signature = sig or hmac.new(SECRET.encode(), raw, hashlib.sha256).hexdigest()
        return client.post(
            BASE + "webhook", content=raw, headers={"X-Razorpay-Signature": signature}
        )

    return SimpleNamespace(**locals())


def test_raw_body_and_unrelated(flow, monkeypatch):
    f = flow
    raw = json.dumps(f.event).encode()
    assert (
        f.send(
            raw + b" ", hmac.new(SECRET.encode(), raw, hashlib.sha256).hexdigest()
        ).status_code
        == 401
    )
    assert f.send(b"{").status_code == 400
    assert f.send(b"a" * 262145).status_code == 413
    f.event["event"] = "payment.authorized"
    assert f.send().json() == {"status": "ignored"}
    f.service.fetch_order.assert_not_called()
    monkeypatch.setattr(routes.settings, "razorpay_webhook_secret", None)
    f.start("monthly")
    assert "tdf_recovery" not in f.order["notes"]
    assert f.send().status_code == 503
    f.access.grant_manual_access.assert_not_called()


@pytest.mark.parametrize(
    "case",
    [
        "old",
        "unrelated",
        "tamper",
        "owner",
        "currency",
        "refund",
        "amount",
        "order",
        "not_paid",
        "authorized",
        "late",
        "unavailable",
        "storage",
    ],
)
def test_fail_closed(flow, case):
    f = flow
    if case == "old":
        f.order["notes"].pop("tdf_recovery")
    if case == "unrelated":
        f.order["notes"]["source"] = "other"
    if case == "tamper":
        f.order["notes"]["coupon_code"] = "other"
    if case == "owner":
        f.auth.recovery_account_id.return_value = "new_user"
    if case == "currency":
        f.payment["currency"] = "USD"
    if case == "refund":
        f.payment["amount_refunded"] = 1
    if case == "amount":
        f.payment["amount"] = 123
    if case == "order":
        f.payment["order_id"] = "order_B"
    if case == "not_paid":
        f.order["status"] = "attempted"
    if case == "authorized":
        f.payment["status"] = "authorized"
    if case == "late":
        f.event["created_at"] -= 3 * 86400
    if case == "unavailable":
        f.service.fetch_order.side_effect = RuntimeError("private")
    if case == "storage":
        f.access.postgres_url = None
    response = f.send()
    assert response.status_code == (
        200 if case in ("old", "unrelated", "refund") else 503
    )
    assert "private" not in response.text
    f.access.grant_manual_access.assert_not_called()


@pytest.mark.parametrize("term,price", [("monthly", 199), ("yearly", 999)])
def test_guest_browser_closed(flow, term, price):
    f = flow
    f.start(term)
    f.event["payload"]["payment"]["entity"] = f.payment.copy()
    assert f.send().json() == {"status": "processed"}
    args = f.access.grant_manual_access.call_args.kwargs
    assert args["email"] == EMAIL and args["amount_inr"] == price
    assert args["recovery_account_id"] == "u1" and args["payment_reference"] == "pay_P1"


def test_real_postgres_replay(flow, tmp_path, monkeypatch):
    pgserver = pytest.importorskip("pgserver")
    pg = pgserver.get_server(tmp_path / "pg")
    try:
        f = flow
        access = PremiumAccessService(postgres_url=pg.get_uri())
        monkeypatch.setattr(routes, "premium_access_service", access)
        with access._postgres_connect() as c:
            c.execute(
                "CREATE TABLE playground_users(id text primary key, email text unique)"
            )
            c.execute("INSERT INTO playground_users VALUES('u1',%s)", (EMAIL,))
            access._ensure_schema(c.cursor())
            access._ensure_purchase_record_schema(c.cursor())

        real_auth = AuthService(postgres_url=pg.get_uri())
        f.auth.recovery_account_id.side_effect = real_auth.recovery_account_id

        def callback():
            return f.client.post(
                BASE + "verify-payment",
                headers={"Authorization": "Bearer demo"},
                json=dict(
                    razorpay_order_id="order_A1",
                    razorpay_payment_id="pay_P1",
                    razorpay_signature="fixture",
                    billing_interval="monthly",
                    amount_inr=199,
                ),
            )

        # First prove the webhook can complete the purchase by itself.
        f.start("yearly")
        f.payment["id"] = "pay_Annual1"
        f.order["id"] = f.payment["order_id"] = "order_Annual1"
        f.event["payload"]["payment"]["entity"] = f.payment.copy()
        assert f.send().status_code == 200
        annual = access.get_access(EMAIL)
        assert annual["amount_inr"] == 999
        f.start("monthly")
        f.payment["id"] = "pay_P1"
        f.order["id"] = f.payment["order_id"] = "order_A1"
        f.event["payload"]["payment"]["entity"] = f.payment.copy()
        with ThreadPoolExecutor(4) as pool:
            replies = list(
                pool.map(lambda call: call(), [f.send, callback, f.send, f.send])
            )
        assert [r.status_code for r in replies] == [200] * 4
        assert len(access.list_purchase_records()) == 2
        grant = access.get_access(EMAIL)
        assert grant == annual and f.send().status_code == 200
        assert grant == access.get_access(EMAIL)
        with access._postgres_connect() as c:
            c.execute("DELETE FROM premium_access_grants WHERE email=%s", (EMAIL,))
        assert f.send().status_code == 200 and not access.get_access(EMAIL)
        assert callback().status_code == 409 and not access.get_access(EMAIL)
        assert len(access.list_purchase_records()) == 2
    finally:
        pg.cleanup()


def test_wrong_signed_in_account(flow):
    flow.auth.get_profile.return_value = SimpleNamespace(
        id="u2", email="other@example.invalid"
    )
    response = flow.client.post(
        BASE + "verify-payment",
        headers={"Authorization": "Bearer demo"},
        json=dict(
            razorpay_order_id="order_A1",
            razorpay_payment_id="pay_P1",
            razorpay_signature="fixture",
            billing_interval="monthly",
            amount_inr=199,
        ),
    )
    assert response.status_code == 400
    flow.access.grant_manual_access.assert_not_called()


@pytest.mark.parametrize(
    "case", ["owner", "tag", "authorized", "refunded", "amount", "coupon"]
)
def test_callback_rechecks_capture(flow, case):
    f = flow
    if case == "owner":
        f.auth.get_profile.return_value.id = "u2"
    if case == "tag":
        f.order["notes"]["tdf_recovery"] = "changed"
    if case == "authorized":
        f.payment["status"] = "authorized"
    if case == "refunded":
        f.payment["amount_refunded"] = 19900
    if case == "amount":
        f.payment["amount"] = 99900
    if case == "coupon":
        f.order["notes"]["coupon_code"] = "NEW"
    r = f.client.post(
        BASE + "verify-payment",
        headers={"Authorization": "Bearer demo"},
        json=dict(
            razorpay_order_id="order_A1",
            razorpay_payment_id="pay_P1",
            razorpay_signature="fixture",
            billing_interval="monthly",
            amount_inr=199,
        ),
    )
    assert r.status_code in (400, 409)
    f.access.grant_manual_access.assert_not_called()


def test_empty_coupon_note_omitted_by_provider(flow):
    del flow.order["notes"]["coupon_code"]
    assert flow.send().json() == {"status": "processed"}
    assert flow.access.grant_manual_access.call_args.kwargs["coupon_code"] is None
