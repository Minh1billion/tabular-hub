import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.core.exceptions import PayloadTooLargeError
from app.modules.resources import service as rs

KEY = "ws/abc-data.csv"
LIMITS = {"max_resource_size_bytes": 100, "max_total_storage_bytes": 1000}


@pytest.fixture
def env(monkeypatch):
    run = SimpleNamespace(id=uuid.uuid4(), kind="import", spec={"staging_key": KEY})
    ns = SimpleNamespace(
        db=MagicMock(),
        workspace=SimpleNamespace(id=uuid.uuid4(), owner_id=uuid.uuid4()),
        run=run,
        exists=MagicMock(return_value=True),
        size=MagicMock(return_value=60),
        delete=MagicMock(),
        enqueue=MagicMock(),
        mark_queued=MagicMock(return_value=run),
        usage=MagicMock(return_value=100),
    )
    monkeypatch.setattr(rs.run_service, "get_run", lambda db, workspace_id, run_id: ns.run)
    monkeypatch.setattr(rs.run_service, "mark_queued", ns.mark_queued)
    monkeypatch.setattr(rs.staging, "exists", ns.exists)
    monkeypatch.setattr(rs.staging, "size", ns.size)
    monkeypatch.setattr(rs.staging, "delete", ns.delete)
    monkeypatch.setattr(rs.billing_service, "get_plan_limits", lambda db, owner_id: LIMITS)
    monkeypatch.setattr(rs.billing_service, "get_storage_used", lambda db, owner_id: ns.usage())
    monkeypatch.setattr(rs, "enqueue_run", ns.enqueue)
    return ns


def call(env):
    return rs.confirm_upload(env.db, workspace=env.workspace, run_id=uuid.uuid4())


@pytest.mark.test_id("WB-121")
def test_run_not_found(env):
    env.run = None
    with pytest.raises(HTTPException) as exc:
        call(env)
    assert exc.value.status_code == 404
    env.enqueue.assert_not_called()


@pytest.mark.test_id("WB-122")
def test_run_is_not_import_kind(env):
    env.run.kind = "export"
    with pytest.raises(HTTPException) as exc:
        call(env)
    assert exc.value.status_code == 404
    env.exists.assert_not_called()


@pytest.mark.test_id("WB-123")
def test_upload_missing_in_staging(env):
    env.exists.return_value = False
    with pytest.raises(HTTPException) as exc:
        call(env)
    assert exc.value.status_code == 400
    env.size.assert_not_called()


@pytest.mark.test_id("WB-124")
def test_file_exceeds_plan_limit(env):
    env.size.return_value = 101
    with pytest.raises(PayloadTooLargeError):
        call(env)
    env.delete.assert_called_once_with(KEY)
    env.enqueue.assert_not_called()


@pytest.mark.test_id("WB-125")
def test_total_storage_exceeded(env):
    env.size.return_value = 60
    env.usage.return_value = 950
    with pytest.raises(PayloadTooLargeError):
        call(env)
    env.delete.assert_called_once_with(KEY)
    env.enqueue.assert_not_called()


@pytest.mark.test_id("WB-126")
def test_success(env):
    result = call(env)
    assert result is env.run
    assert env.run.spec["size_bytes"] == 60
    env.db.commit.assert_called()
    env.mark_queued.assert_called_once()
    env.enqueue.assert_called_once_with(str(env.run.id))
    env.delete.assert_not_called()


@pytest.mark.test_id("WB-127")
def test_exact_limits_are_accepted(env):
    env.size.return_value = 100
    env.usage.return_value = 900
    assert call(env) is env.run
    env.enqueue.assert_called_once()
