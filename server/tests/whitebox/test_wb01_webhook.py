"""WB-01 - handle_webhook_event (app/billing/service.py). V(G) = 10, 10 basis paths."""
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.billing import models as billing_models
from app.billing import service

SUB_ID = "sub_123"


def make_sub(tier="pro", status="active"):
    return SimpleNamespace(
        tier=tier,
        status=status,
        stripe_subscription_id=SUB_ID,
        cancel_at_period_end=False,
        current_period_end=None,
    )


def make_db(*first_results):
    """db.query(...).filter(...).first() lan luot tra ve cac gia tri truyen vao."""
    db = MagicMock()
    db.query.return_value.filter.return_value.first.side_effect = list(first_results)
    return db


def event(event_type, obj, event_id="evt_1"):
    return {"id": event_id, "type": event_type, "data": {"object": obj}}


@pytest.fixture
def stripe_event(monkeypatch):
    def apply(ev):
        monkeypatch.setattr(service.stripe.Webhook, "construct_event", lambda *a, **k: ev)

    return apply


@pytest.fixture(autouse=True)
def price_map(monkeypatch):
    monkeypatch.setattr(service, "tier_for_price", lambda pid: "pro" if pid == "price_pro" else None)


def updated_obj(price_id="price_pro", status="active"):
    return {
        "id": SUB_ID,
        "items": {"data": [{"price": {"id": price_id}}]},
        "status": status,
        "cancel_at_period_end": True,
        "current_period_end": 1_800_000_000,
    }


def recorded_event_id(db):
    db.add.assert_called_once()
    added = db.add.call_args[0][0]
    assert isinstance(added, billing_models.ProcessedWebhookEvent)
    return added.stripe_event_id


# P1: D1 = T (su kien da xu ly) -> thoat som
def test_wb_tc_01_duplicate_event_is_ignored(stripe_event):
    stripe_event(event("invoice.payment_failed", {"customer": "cus_1"}))
    db = make_db(object())
    service.handle_webhook_event(db, b"{}", "sig")
    db.add.assert_not_called()
    db.commit.assert_not_called()


# P2: checkout.session.completed
def test_wb_tc_02_checkout_completed(stripe_event, monkeypatch):
    sub = make_sub(tier="free", status="incomplete")
    sub.stripe_subscription_id = None
    uid = uuid.uuid4()
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id: sub)
    stripe_event(event("checkout.session.completed", {
        "metadata": {"user_id": str(uid), "tier": "pro"}, "subscription": SUB_ID}))
    db = make_db(None)
    service.handle_webhook_event(db, b"{}", "sig")
    assert (sub.tier, sub.status, sub.stripe_subscription_id) == ("pro", "active", SUB_ID)
    assert recorded_event_id(db) == "evt_1"


# P3: subscription created/updated, tim thay sub, tier hop le
@pytest.mark.parametrize("etype", ["customer.subscription.created", "customer.subscription.updated"])
def test_wb_tc_03_subscription_updated_with_known_price(stripe_event, etype):
    sub = make_sub(tier="free")
    stripe_event(event(etype, updated_obj("price_pro", "active")))
    db = make_db(None, sub)
    service.handle_webhook_event(db, b"{}", "sig")
    assert sub.tier == "pro"
    assert sub.status == "active"
    assert sub.cancel_at_period_end is True
    assert sub.current_period_end == datetime.fromtimestamp(1_800_000_000, tz=timezone.utc)
    recorded_event_id(db)


# P4: tim thay sub nhung price khong khop tier nao -> giu nguyen tier
def test_wb_tc_04_subscription_updated_with_unknown_price(stripe_event):
    sub = make_sub(tier="pro")
    stripe_event(event("customer.subscription.updated", updated_obj("price_other", "past_due")))
    db = make_db(None, sub)
    service.handle_webhook_event(db, b"{}", "sig")
    assert sub.tier == "pro"
    assert sub.status == "past_due"
    recorded_event_id(db)


# P5: subscription updated nhung khong co sub trong DB
def test_wb_tc_05_subscription_updated_but_sub_not_found(stripe_event):
    stripe_event(event("customer.subscription.updated", updated_obj()))
    db = make_db(None, None)
    service.handle_webhook_event(db, b"{}", "sig")
    assert db.commit.call_count == 1  # chi commit khi ghi nhan event da xu ly
    recorded_event_id(db)


# P6: subscription deleted, tim thay sub
def test_wb_tc_06_subscription_deleted(stripe_event):
    sub = make_sub(tier="pro")
    stripe_event(event("customer.subscription.deleted", {"id": SUB_ID}))
    db = make_db(None, sub)
    service.handle_webhook_event(db, b"{}", "sig")
    assert (sub.tier, sub.status, sub.stripe_subscription_id) == ("free", "canceled", None)
    recorded_event_id(db)


# P7: subscription deleted nhung khong co sub
def test_wb_tc_07_subscription_deleted_but_sub_not_found(stripe_event):
    stripe_event(event("customer.subscription.deleted", {"id": SUB_ID}))
    db = make_db(None, None)
    service.handle_webhook_event(db, b"{}", "sig")
    assert db.commit.call_count == 1
    recorded_event_id(db)


# P8: invoice.payment_failed, tim thay sub
def test_wb_tc_08_payment_failed(stripe_event):
    sub = make_sub(tier="pro", status="active")
    stripe_event(event("invoice.payment_failed", {"customer": "cus_1"}))
    db = make_db(None, sub)
    service.handle_webhook_event(db, b"{}", "sig")
    assert sub.status == "past_due"
    assert sub.tier == "pro"
    recorded_event_id(db)


# P9: invoice.payment_failed nhung khong co sub
def test_wb_tc_09_payment_failed_but_sub_not_found(stripe_event):
    stripe_event(event("invoice.payment_failed", {"customer": "cus_x"}))
    db = make_db(None, None)
    service.handle_webhook_event(db, b"{}", "sig")
    assert db.commit.call_count == 1
    recorded_event_id(db)


# P10: loai su kien khong duoc ho tro -> chi ghi nhan da xu ly
def test_wb_tc_10_unknown_event_type(stripe_event):
    stripe_event(event("charge.succeeded", {}))
    db = make_db(None)
    service.handle_webhook_event(db, b"{}", "sig")
    assert db.query.call_count == 1  # chi truy van kiem tra trung lap
    recorded_event_id(db)


# Bo sung: chu ky khong hop le -> ngoai le lan truyen, khong ghi DB
def test_wb_tc_11_invalid_signature_raises(monkeypatch):
    def boom(*a, **k):
        raise ValueError("bad signature")

    monkeypatch.setattr(service.stripe.Webhook, "construct_event", boom)
    db = make_db()
    with pytest.raises(ValueError):
        service.handle_webhook_event(db, b"{}", "bad")
    db.add.assert_not_called()
