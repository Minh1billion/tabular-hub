from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
import stripe

from app.core.exceptions import OverQuotaReadOnlyError
from app.modules.billing import checkout, plans, service, stripe_sync
from app.modules.billing.schemas import PlanRead, SubscriptionRead

NOW = datetime(2026, 12, 8, tzinfo=timezone.utc)
FREE = plans.PLAN_LIMITS["free"]
PRO = plans.PLAN_LIMITS["pro"]


@pytest.fixture(autouse=True)
def billing_settings(monkeypatch):
    monkeypatch.setattr(service.settings, "PAST_DUE_GRACE_DAYS", 7)
    monkeypatch.setattr(service.settings, "OVER_QUOTA_CLEANUP_DAYS", 30)
    monkeypatch.setattr(service.settings, "RUN_MEMORY_CEILING_MB", 0)


@pytest.mark.test_id("WB-037")
def test_public_limits_expose_every_enforced_limit():
    exposed = service.public_limits(PRO)
    assert set(exposed) <= set(PlanRead.model_fields)
    assert set(exposed) <= set(SubscriptionRead.model_fields)
    assert set(exposed) == {k for k in PRO if k != "stripe_price_id"}


@pytest.mark.test_id("WB-038")
def test_public_limits_apply_run_memory_ceiling(monkeypatch):
    monkeypatch.setattr(service.settings, "RUN_MEMORY_CEILING_MB", 512)
    assert service.public_limits(plans.PLAN_LIMITS["team"])["max_run_memory_bytes"] == 512 * plans.MB


@pytest.mark.test_id("WB-039")
def test_list_plans_include_all_limits(monkeypatch):
    price = SimpleNamespace(
        product=SimpleNamespace(name="Paid"),
        unit_amount=1000,
        currency="usd",
        recurring=SimpleNamespace(interval="month"),
    )
    monkeypatch.setattr(stripe.Price, "retrieve", lambda *a, **k: price)
    monkeypatch.setitem(plans.PLAN_LIMITS["pro"], "stripe_price_id", "price_pro")
    monkeypatch.setitem(plans.PLAN_LIMITS["team"], "stripe_price_id", "price_team")
    for item in checkout.list_plans():
        PlanRead(**item)
        for key in ("max_active_runs", "max_run_memory_bytes", "max_export_bytes"):
            assert item[key] == plans.PLAN_LIMITS[item["tier"]][key]


# ---- past_due grace period ----------------------------------------------------------------------


def make_sub(status, since=None, tier="pro"):
    return SimpleNamespace(tier=tier, status=status, past_due_since=since)


@pytest.mark.test_id("WB-040")
def test_active_and_trialing_use_plan_limits():
    for status in ("active", "trialing"):
        assert service.effective_limits(make_sub(status), NOW) is PRO


@pytest.mark.test_id("WB-041")
def test_past_due_within_grace_keeps_plan_limits():
    sub = make_sub("past_due", NOW - timedelta(days=6, hours=23))
    assert service.effective_limits(sub, NOW) is PRO
    assert service.grace_period_ends_at(sub) == sub.past_due_since + timedelta(days=7)


@pytest.mark.test_id("WB-042")
def test_past_due_after_grace_falls_back_to_free():
    sub = make_sub("past_due", NOW - timedelta(days=7, seconds=1))
    assert service.effective_limits(sub, NOW) is FREE


@pytest.mark.test_id("WB-043")
def test_past_due_without_timestamp_falls_back_to_free():
    assert service.effective_limits(make_sub("past_due"), NOW) is FREE
    assert service.grace_period_ends_at(make_sub("past_due")) is None


@pytest.mark.test_id("WB-044")
@pytest.mark.parametrize("status", ["unpaid", "canceled", "incomplete", "incomplete_expired"])
def test_other_statuses_fall_back_to_free(status):
    sub = make_sub(status, NOW)
    assert service.effective_limits(sub, NOW) is FREE
    assert service.grace_period_ends_at(sub) is None


@pytest.mark.test_id("WB-045")
def test_naive_timestamp_is_treated_as_utc():
    assert service.effective_limits(make_sub("past_due", datetime(2026, 12, 6)), NOW) is PRO


def stripe_sub(status):
    return {
        "id": "sub_1",
        "items": {"data": [{"price": {"id": "price_pro"}}]},
        "status": status,
        "cancel_at_period_end": False,
        "current_period_end": 1_800_000_000,
    }


@pytest.mark.test_id("WB-046")
def test_grace_starts_once_and_clears_on_recovery(monkeypatch):
    monkeypatch.setattr(stripe_sync, "tier_for_price", lambda pid: "pro")
    sub = make_sub("active")
    sub.stripe_subscription_id = None
    sub.cancel_at_period_end = False
    sub.current_period_end = None
    stripe_sync.apply_stripe_subscription(sub, stripe_sub("past_due"))
    first = sub.past_due_since
    assert first is not None
    stripe_sync.apply_stripe_subscription(sub, stripe_sub("past_due"))
    assert sub.past_due_since == first
    stripe_sync.apply_stripe_subscription(sub, stripe_sub("active"))
    assert sub.past_due_since is None


# ---- over-quota cleanup window ------------------------------------------------------------------


def make_over_sub(tier="free", status="active", over_since=None, past_due_since=None):
    return SimpleNamespace(
        user_id="u1",
        tier=tier,
        status=status,
        over_quota_since=over_since,
        past_due_since=past_due_since,
        current_period_end=None,
        cancel_at_period_end=False,
    )


def usage(monkeypatch, sub, workspaces, storage_used):
    monkeypatch.setattr(service, "get_or_create_subscription", lambda db, uid, **k: sub)
    monkeypatch.setattr(service, "count_owned_workspaces", lambda db, uid: workspaces)
    monkeypatch.setattr(service, "get_storage_used", lambda db, uid: storage_used)


@pytest.mark.test_id("WB-047")
def test_within_limits_has_no_deadline_and_clears_marker():
    db = MagicMock()
    sub = make_over_sub(over_since=NOW - timedelta(days=3))
    result = service.sync_over_quota(
        db, sub, limits=FREE, workspace_count=5, storage_used=FREE["max_total_storage_bytes"], now=NOW
    )
    assert result is None
    assert sub.over_quota_since is None
    db.commit.assert_called_once()


@pytest.mark.test_id("WB-048")
def test_first_detection_starts_the_cleanup_period():
    db = MagicMock()
    sub = make_over_sub()
    result = service.sync_over_quota(db, sub, limits=FREE, workspace_count=20, storage_used=0, now=NOW)
    assert sub.over_quota_since == NOW
    assert result == NOW + timedelta(days=30)
    db.commit.assert_called_once()


@pytest.mark.test_id("WB-049")
def test_deadline_does_not_move_while_still_over():
    db = MagicMock()
    since = NOW - timedelta(days=10)
    sub = make_over_sub(over_since=since)
    result = service.sync_over_quota(db, sub, limits=FREE, workspace_count=1, storage_used=50 * plans.GB, now=NOW)
    assert sub.over_quota_since == since
    assert result == since + timedelta(days=30)
    db.commit.assert_not_called()


@pytest.mark.test_id("WB-050")
@pytest.mark.parametrize("days_over, blocked", [(29, False), (30, True)])
def test_writes_are_blocked_only_after_deadline(monkeypatch, days_over, blocked):
    sub = make_over_sub(over_since=NOW - timedelta(days=days_over))
    usage(monkeypatch, sub, workspaces=20, storage_used=0)
    if blocked:
        with pytest.raises(OverQuotaReadOnlyError):
            service.assert_owner_writable(MagicMock(), "u1", NOW)
    else:
        service.assert_owner_writable(MagicMock(), "u1", NOW)


@pytest.mark.test_id("WB-051")
def test_cleaning_up_restores_writes(monkeypatch):
    sub = make_over_sub(over_since=NOW - timedelta(days=90))
    usage(monkeypatch, sub, workspaces=5, storage_used=0)
    service.assert_owner_writable(MagicMock(), "u1", NOW)
    assert sub.over_quota_since is None


@pytest.mark.test_id("WB-052")
def test_cancelled_paid_plan_is_measured_against_free_limits(monkeypatch):
    sub = make_over_sub(tier="pro", status="canceled")
    usage(monkeypatch, sub, workspaces=20, storage_used=0)
    service.assert_owner_writable(MagicMock(), "u1", NOW)
    assert sub.over_quota_since == NOW


@pytest.mark.test_id("WB-053")
def test_expired_past_due_grace_starts_cleanup(monkeypatch):
    sub = make_over_sub(tier="pro", status="past_due", past_due_since=NOW - timedelta(days=8))
    usage(monkeypatch, sub, workspaces=12, storage_used=0)
    service.assert_owner_writable(MagicMock(), "u1", NOW)
    assert sub.over_quota_since == NOW


@pytest.mark.test_id("WB-054")
def test_overview_reports_deadline_and_read_only(monkeypatch):
    sub = make_over_sub(over_since=datetime.now(timezone.utc) - timedelta(days=31))
    usage(monkeypatch, sub, workspaces=9, storage_used=0)
    overview = service.get_subscription_overview(MagicMock(), "u1")
    assert overview.read_only is True
    assert overview.over_quota_deadline is not None
    assert overview.workspace_count == 9
    assert overview.max_workspaces == FREE["max_workspaces"]
