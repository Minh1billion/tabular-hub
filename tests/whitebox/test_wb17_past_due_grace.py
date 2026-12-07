from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.billing import plans, service

NOW = datetime(2026, 12, 8, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def grace_days(monkeypatch):
    monkeypatch.setattr(service.settings, "PAST_DUE_GRACE_DAYS", 7)


def make_sub(status, since=None, tier="pro"):
    return SimpleNamespace(tier=tier, status=status, past_due_since=since)


def test_wb_tc_01_active_and_trialing_use_plan_limits():
    for status in ("active", "trialing"):
        assert service.effective_limits(make_sub(status), NOW) is plans.PLAN_LIMITS["pro"]


def test_wb_tc_02_past_due_within_grace_keeps_plan_limits():
    sub = make_sub("past_due", NOW - timedelta(days=6, hours=23))
    assert service.effective_limits(sub, NOW) is plans.PLAN_LIMITS["pro"]
    assert service.grace_period_ends_at(sub) == sub.past_due_since + timedelta(days=7)


def test_wb_tc_03_past_due_after_grace_falls_back_to_free():
    sub = make_sub("past_due", NOW - timedelta(days=7, seconds=1))
    assert service.effective_limits(sub, NOW) is plans.PLAN_LIMITS["free"]


def test_wb_tc_04_past_due_without_timestamp_falls_back_to_free():
    assert service.effective_limits(make_sub("past_due"), NOW) is plans.PLAN_LIMITS["free"]
    assert service.grace_period_ends_at(make_sub("past_due")) is None


def test_wb_tc_05_other_statuses_fall_back_to_free():
    for status in ("unpaid", "canceled", "incomplete", "incomplete_expired"):
        sub = make_sub(status, NOW)
        assert service.effective_limits(sub, NOW) is plans.PLAN_LIMITS["free"]
        assert service.grace_period_ends_at(sub) is None


def test_wb_tc_06_naive_timestamp_is_treated_as_utc():
    sub = make_sub("past_due", datetime(2026, 12, 6))
    assert service.effective_limits(sub, NOW) is plans.PLAN_LIMITS["pro"]


def stripe_sub(status):
    return {
        "id": "sub_1",
        "items": {"data": [{"price": {"id": "price_pro"}}]},
        "status": status,
        "cancel_at_period_end": False,
        "current_period_end": 1_800_000_000,
    }


def test_wb_tc_07_grace_starts_once_and_clears_on_recovery(monkeypatch):
    monkeypatch.setattr(service, "tier_for_price", lambda pid: "pro")
    sub = make_sub("active")
    sub.stripe_subscription_id = None
    sub.cancel_at_period_end = False
    sub.current_period_end = None
    service._apply_stripe_subscription(sub, stripe_sub("past_due"))
    first = sub.past_due_since
    assert first is not None
    service._apply_stripe_subscription(sub, stripe_sub("past_due"))
    assert sub.past_due_since == first
    service._apply_stripe_subscription(sub, stripe_sub("active"))
    assert sub.past_due_since is None
