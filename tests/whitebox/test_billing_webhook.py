import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
import stripe
from sqlalchemy.exc import IntegrityError

from app.core.exceptions import AppError, ConflictError
from app.modules.billing import checkout, service, stripe_sync, webhooks
from app.modules.billing import models as billing_models
from app.modules.billing.plans import PLAN_LIMITS

SUB_ID = "sub_123"
UID = uuid.uuid4()


def make_sub(tier="pro", status="active", stripe_subscription_id=SUB_ID):
    return SimpleNamespace(
        tier=tier,
        status=status,
        stripe_subscription_id=stripe_subscription_id,
        cancel_at_period_end=False,
        current_period_end=None,
        past_due_since=None,
    )


def make_db(*first_results):
    db = MagicMock()
    db.query.return_value.filter.return_value.first.side_effect = list(first_results)
    return db


def event(event_type, obj, event_id="evt_1"):
    return {"id": event_id, "type": event_type, "data": {"object": obj}}


def stripe_sub_obj(price_id="price_pro", status="active", sub_id=SUB_ID, metadata=None):
    return {
        "id": sub_id,
        "items": {"data": [{"id": "si_1", "price": {"id": price_id}}]},
        "status": status,
        "cancel_at_period_end": True,
        "current_period_end": 1_800_000_000,
        "metadata": metadata or {},
    }


@pytest.fixture
def stripe_event(monkeypatch):
    def apply(ev):
        monkeypatch.setattr(stripe.Webhook, "construct_event", lambda *a, **k: ev)

    return apply


@pytest.fixture
def stripe_state(monkeypatch):
    holder = {"sub": stripe_sub_obj()}
    monkeypatch.setattr(stripe.Subscription, "retrieve", lambda sid: holder["sub"])
    return holder


@pytest.fixture(autouse=True)
def price_map(monkeypatch):
    monkeypatch.setattr(
        stripe_sync, "tier_for_price", lambda pid: {"price_pro": "pro", "price_team": "team"}.get(pid)
    )


def recorded_event_id(db):
    db.add.assert_called_once()
    added = db.add.call_args[0][0]
    assert isinstance(added, billing_models.ProcessedWebhookEvent)
    return added.stripe_event_id


@pytest.mark.test_id("WB-055")
def test_duplicate_event_is_ignored(stripe_event):
    stripe_event(event("invoice.payment_failed", {"subscription": SUB_ID}))
    db = make_db()
    db.begin_nested.return_value.__exit__.side_effect = IntegrityError("x", {}, Exception())
    webhooks.handle_webhook_event(db, b"{}", "sig")
    db.commit.assert_not_called()


@pytest.mark.test_id("WB-056")
def test_checkout_completed(stripe_event, stripe_state, monkeypatch):
    sub = make_sub(tier="free", status="incomplete", stripe_subscription_id=None)
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
    stripe_event(event("checkout.session.completed", {
        "metadata": {"user_id": str(UID), "tier": "pro"}, "subscription": SUB_ID}))
    db = make_db(None)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert (sub.tier, sub.status, sub.stripe_subscription_id) == ("pro", "active", SUB_ID)
    assert recorded_event_id(db) == "evt_1"
    assert db.commit.call_count == 1


@pytest.mark.test_id("WB-057")
def test_checkout_completed_with_existing_subscription_cancels_new_one(stripe_event, monkeypatch):
    sub = make_sub(tier="pro", stripe_subscription_id="sub_old")
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
    cancel = MagicMock()
    monkeypatch.setattr(stripe.Subscription, "cancel", cancel)
    stripe_event(event("checkout.session.completed", {
        "metadata": {"user_id": str(UID), "tier": "team"}, "subscription": "sub_new"}))
    db = make_db()
    webhooks.handle_webhook_event(db, b"{}", "sig")
    cancel.assert_called_once_with("sub_new", invoice_now=True, prorate=True)
    assert (sub.tier, sub.stripe_subscription_id) == ("pro", "sub_old")


@pytest.mark.test_id("WB-058")
@pytest.mark.parametrize("etype", ["customer.subscription.created", "customer.subscription.updated"])
def test_subscription_updated_uses_fresh_stripe_state(stripe_event, stripe_state, etype):
    sub = make_sub(tier="free")
    stripe_event(event(etype, {"id": SUB_ID, "status": "canceled"}))
    db = make_db(sub)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert sub.tier == "pro"
    assert sub.status == "active"
    assert sub.cancel_at_period_end is True
    assert sub.current_period_end == datetime.fromtimestamp(1_800_000_000, tz=timezone.utc)
    recorded_event_id(db)


@pytest.mark.test_id("WB-059")
def test_unknown_price_keeps_tier_and_updates_status(stripe_event, stripe_state):
    stripe_state["sub"] = stripe_sub_obj("price_other", "past_due")
    sub = make_sub(tier="pro")
    stripe_event(event("customer.subscription.updated", {"id": SUB_ID}))
    db = make_db(sub)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert sub.tier == "pro"
    assert sub.status == "past_due"


@pytest.mark.test_id("WB-060")
def test_subscription_updated_but_sub_not_found(stripe_event, stripe_state):
    stripe_event(event("customer.subscription.updated", {"id": SUB_ID}))
    db = make_db(None)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert db.commit.call_count == 1
    recorded_event_id(db)


@pytest.mark.test_id("WB-061")
def test_updated_before_checkout_adopts_by_metadata(stripe_event, stripe_state, monkeypatch):
    stripe_state["sub"] = stripe_sub_obj(metadata={"user_id": str(UID)})
    sub = make_sub(tier="free", status="active", stripe_subscription_id=None)
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
    stripe_event(event("customer.subscription.updated", {"id": SUB_ID}))
    db = make_db(None)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert (sub.tier, sub.stripe_subscription_id) == ("pro", SUB_ID)


@pytest.mark.test_id("WB-062")
def test_event_for_old_subscription_is_ignored(stripe_event, stripe_state, monkeypatch):
    stripe_state["sub"] = stripe_sub_obj(sub_id="sub_old", metadata={"user_id": str(UID)})
    sub = make_sub(tier="team", stripe_subscription_id="sub_new")
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
    stripe_event(event("customer.subscription.updated", {"id": "sub_old"}))
    db = make_db(None)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert (sub.tier, sub.stripe_subscription_id) == ("team", "sub_new")


@pytest.mark.test_id("WB-063")
def test_subscription_deleted(stripe_event, stripe_state):
    stripe_state["sub"] = stripe_sub_obj(status="canceled")
    sub = make_sub(tier="pro")
    stripe_event(event("customer.subscription.deleted", {"id": SUB_ID}))
    db = make_db(sub)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert (sub.tier, sub.status, sub.stripe_subscription_id) == ("free", "canceled", None)
    recorded_event_id(db)


@pytest.mark.test_id("WB-064")
def test_subscription_deleted_but_sub_not_found(stripe_event, stripe_state):
    stripe_state["sub"] = stripe_sub_obj(status="canceled")
    stripe_event(event("customer.subscription.deleted", {"id": SUB_ID}))
    db = make_db(None)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert db.commit.call_count == 1


@pytest.mark.test_id("WB-065")
def test_payment_failed(stripe_event, stripe_state):
    stripe_state["sub"] = stripe_sub_obj(status="past_due")
    sub = make_sub(tier="pro", status="active")
    stripe_event(event("invoice.payment_failed", {"subscription": SUB_ID}))
    db = make_db(sub)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert sub.status == "past_due"
    assert sub.tier == "pro"
    assert sub.past_due_since is not None


@pytest.mark.test_id("WB-066")
def test_invoice_paid_restores_active(stripe_event, stripe_state):
    sub = make_sub(tier="pro", status="past_due")
    sub.past_due_since = datetime.now(timezone.utc)
    stripe_event(event("invoice.paid", {"parent": {"subscription_details": {"subscription": SUB_ID}}}))
    db = make_db(sub)
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert sub.status == "active"
    assert sub.past_due_since is None


@pytest.mark.test_id("WB-067")
def test_invoice_without_subscription_is_noop(stripe_event):
    stripe_event(event("invoice.payment_failed", {"customer": "cus_x"}))
    db = make_db()
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert db.commit.call_count == 1
    recorded_event_id(db)


@pytest.mark.test_id("WB-068")
def test_unknown_event_type(stripe_event):
    stripe_event(event("charge.succeeded", {}))
    db = make_db()
    webhooks.handle_webhook_event(db, b"{}", "sig")
    assert db.query.call_count == 0
    recorded_event_id(db)


@pytest.mark.test_id("WB-069")
def test_invalid_signature_raises(monkeypatch):
    def boom(*a, **k):
        raise ValueError("bad signature")

    monkeypatch.setattr(stripe.Webhook, "construct_event", boom)
    db = make_db()
    with pytest.raises(ValueError):
        webhooks.handle_webhook_event(db, b"{}", "bad")
    db.add.assert_not_called()


@pytest.mark.test_id("WB-070")
def test_failure_rolls_back_marker(stripe_event, monkeypatch):
    def boom(sid):
        raise RuntimeError("stripe down")

    monkeypatch.setattr(stripe.Subscription, "retrieve", boom)
    stripe_event(event("customer.subscription.updated", {"id": SUB_ID}))
    db = make_db()
    with pytest.raises(RuntimeError):
        webhooks.handle_webhook_event(db, b"{}", "sig")
    db.rollback.assert_called_once()
    db.commit.assert_not_called()


@pytest.mark.test_id("WB-071")
def test_checkout_blocked_when_subscription_exists_in_any_status(monkeypatch):
    user = SimpleNamespace(id=UID, email="a@b.c")
    for status in ("active", "trialing", "past_due", "unpaid", "incomplete"):
        sub = make_sub(tier="pro", status=status)
        monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
        with pytest.raises(ConflictError):
            checkout.create_checkout_session(MagicMock(), user, "team")


@pytest.mark.test_id("WB-072")
def test_change_plan_modifies_existing_subscription(monkeypatch):
    user = SimpleNamespace(id=UID, email="a@b.c")
    sub = make_sub(tier="pro", status="active")
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
    monkeypatch.setitem(PLAN_LIMITS["team"], "stripe_price_id", "price_team")
    monkeypatch.setattr(stripe.Subscription, "retrieve", lambda sid: stripe_sub_obj())
    modify = MagicMock(return_value=stripe_sub_obj("price_team"))
    monkeypatch.setattr(stripe.Subscription, "modify", modify)
    monkeypatch.setattr(service, "get_subscription_overview", lambda db, uid: "overview")
    db = MagicMock()
    assert checkout.change_plan(db, user, "team") == "overview"
    assert modify.call_args[0][0] == SUB_ID
    assert modify.call_args[1]["items"] == [{"id": "si_1", "price": "price_team"}]
    assert (sub.tier, sub.stripe_subscription_id) == ("team", SUB_ID)
    db.commit.assert_called_once()


@pytest.mark.test_id("WB-073")
def test_change_plan_rejects_without_subscription_or_downgrade(monkeypatch):
    user = SimpleNamespace(id=UID, email="a@b.c")
    monkeypatch.setitem(PLAN_LIMITS["pro"], "stripe_price_id", "price_pro")
    monkeypatch.setitem(PLAN_LIMITS["team"], "stripe_price_id", "price_team")
    sub = make_sub(tier="free", stripe_subscription_id=None)
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
    with pytest.raises(AppError):
        checkout.change_plan(MagicMock(), user, "pro")
    sub = make_sub(tier="team")
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, user_id, sub=sub, **k: sub)
    with pytest.raises(AppError):
        checkout.change_plan(MagicMock(), user, "pro")
