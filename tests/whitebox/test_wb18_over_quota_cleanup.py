from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.billing import plans, service
from app.core.exceptions import OverQuotaReadOnlyError

NOW = datetime(2026, 12, 8, tzinfo=timezone.utc)
FREE = plans.PLAN_LIMITS["free"]
PRO = plans.PLAN_LIMITS["pro"]


@pytest.fixture(autouse=True)
def cleanup_days(monkeypatch):
    monkeypatch.setattr(service.settings, "OVER_QUOTA_CLEANUP_DAYS", 30)
    monkeypatch.setattr(service.settings, "PAST_DUE_GRACE_DAYS", 7)


def make_sub(tier="free", status="active", over_since=None, past_due_since=None):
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


def test_wb_tc_01_within_limits_has_no_deadline_and_clears_marker():
    db = MagicMock()
    sub = make_sub(over_since=NOW - timedelta(days=3))
    result = service.sync_over_quota(db, sub, limits=FREE, workspace_count=5, storage_used=FREE["max_total_storage_bytes"], now=NOW)
    assert result is None
    assert sub.over_quota_since is None
    db.commit.assert_called_once()


def test_wb_tc_02_first_detection_starts_the_cleanup_period():
    db = MagicMock()
    sub = make_sub()
    result = service.sync_over_quota(db, sub, limits=FREE, workspace_count=20, storage_used=0, now=NOW)
    assert sub.over_quota_since == NOW
    assert result == NOW + timedelta(days=30)
    db.commit.assert_called_once()


def test_wb_tc_03_deadline_does_not_move_while_still_over():
    db = MagicMock()
    since = NOW - timedelta(days=10)
    sub = make_sub(over_since=since)
    result = service.sync_over_quota(db, sub, limits=FREE, workspace_count=1, storage_used=50 * plans.GB, now=NOW)
    assert sub.over_quota_since == since
    assert result == since + timedelta(days=30)
    db.commit.assert_not_called()


def test_wb_tc_04_writes_allowed_before_deadline(monkeypatch):
    sub = make_sub(over_since=NOW - timedelta(days=29))
    usage(monkeypatch, sub, workspaces=20, storage_used=0)
    service.assert_owner_writable(MagicMock(), "u1", NOW)


def test_wb_tc_05_writes_blocked_after_deadline(monkeypatch):
    sub = make_sub(over_since=NOW - timedelta(days=30))
    usage(monkeypatch, sub, workspaces=20, storage_used=0)
    with pytest.raises(OverQuotaReadOnlyError):
        service.assert_owner_writable(MagicMock(), "u1", NOW)


def test_wb_tc_06_cleaning_up_restores_writes(monkeypatch):
    sub = make_sub(over_since=NOW - timedelta(days=90))
    usage(monkeypatch, sub, workspaces=5, storage_used=0)
    service.assert_owner_writable(MagicMock(), "u1", NOW)
    assert sub.over_quota_since is None


def test_wb_tc_07_cancelled_paid_plan_is_measured_against_free_limits(monkeypatch):
    sub = make_sub(tier="pro", status="canceled")
    usage(monkeypatch, sub, workspaces=20, storage_used=0)
    service.assert_owner_writable(MagicMock(), "u1", NOW)
    assert sub.over_quota_since == NOW


def test_wb_tc_08_paid_plan_in_good_standing_is_not_over(monkeypatch):
    sub = make_sub(tier="pro", status="active")
    usage(monkeypatch, sub, workspaces=20, storage_used=PRO["max_total_storage_bytes"])
    service.assert_owner_writable(MagicMock(), "u1", NOW)
    assert sub.over_quota_since is None


def test_wb_tc_09_expired_past_due_grace_starts_cleanup(monkeypatch):
    sub = make_sub(tier="pro", status="past_due", past_due_since=NOW - timedelta(days=8))
    usage(monkeypatch, sub, workspaces=12, storage_used=0)
    service.assert_owner_writable(MagicMock(), "u1", NOW)
    assert sub.over_quota_since == NOW


def test_wb_tc_10_overview_reports_deadline_and_read_only(monkeypatch):
    sub = make_sub(over_since=datetime.now(timezone.utc) - timedelta(days=31))
    usage(monkeypatch, sub, workspaces=9, storage_used=0)
    overview = service.get_subscription_overview(MagicMock(), "u1")
    assert overview.read_only is True
    assert overview.over_quota_deadline is not None
    assert overview.workspace_count == 9
    assert overview.max_workspaces == FREE["max_workspaces"]
