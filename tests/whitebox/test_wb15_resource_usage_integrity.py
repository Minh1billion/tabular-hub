import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth import models as auth_models
from app.billing import models as billing_models  # noqa: F401
from app.billing.plans import PLAN_LIMITS
from app.database import Base
from app.resources.models import ResourceUsage
from app.resources.usage import upsert_resource_usage
from app.run import models as run_models  # noqa: F401
from app.worker import limits as worker_limits
from app.worker import processor
from app.workspace import models as workspace_models

MB = 1024 * 1024
LIMITS = {**PLAN_LIMITS["free"], "max_resource_size_bytes": 100 * MB, "max_total_storage_bytes": 300 * MB}


@pytest.fixture()
def env():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    user = auth_models.User(email="a@example.com", display_name="a")
    db.add(user)
    db.commit()
    workspace = workspace_models.Workspace(name="ws", owner_id=user.id)
    db.add(workspace)
    db.commit()
    yield db, workspace
    db.close()
    engine.dispose()


def usage(db):
    db.expire_all()
    return {row.key: row.size_bytes for row in db.query(ResourceUsage).all()}


def pipeline_run(workspace, *keys):
    spec = {"nodes": [{"id": f"o{i}", "type": "push_internal", "params": {"key": key}} for i, key in enumerate(keys)]}
    return SimpleNamespace(id=uuid.uuid4(), workspace_id=workspace.id, workspace=workspace, spec=spec)


def test_upsert_inserts_then_updates(env):
    db, ws = env
    upsert_resource_usage(db, workspace_id=ws.id, key="a", size_bytes=10)
    upsert_resource_usage(db, workspace_id=ws.id, key="a", size_bytes=25)
    db.commit()
    assert usage(db) == {"a": 25}


def test_upsert_survives_a_row_inserted_by_another_session(env):
    db, ws = env
    other = sessionmaker(bind=db.get_bind())()
    other.add(ResourceUsage(workspace_id=ws.id, key="a", size_bytes=5))
    other.commit()
    other.close()
    upsert_resource_usage(db, workspace_id=ws.id, key="a", size_bytes=40)
    db.commit()
    assert usage(db) == {"a": 40}


def test_upsert_keeps_other_keys_and_workspaces_apart(env):
    db, ws = env
    other_ws = workspace_models.Workspace(name="o", owner_id=ws.owner_id)
    db.add(other_ws)
    db.commit()
    upsert_resource_usage(db, workspace_id=ws.id, key="a", size_bytes=1)
    upsert_resource_usage(db, workspace_id=ws.id, key="b", size_bytes=2)
    upsert_resource_usage(db, workspace_id=other_ws.id, key="a", size_bytes=3)
    db.commit()
    assert db.query(ResourceUsage).count() == 3


def test_settle_records_usage_for_new_and_existing_keys(env):
    db, ws = env
    db.add(ResourceUsage(workspace_id=ws.id, key="old", size_bytes=1))
    db.commit()
    run = pipeline_run(ws, "old", "new")
    sizes = {"old": 7 * MB, "new": 9 * MB}
    assert worker_limits.settle_pipeline_outputs(
        db, run=run, limits=LIMITS, size_of=sizes.get, delete_dataset=lambda key: None
    ) is None
    assert usage(db) == {"old": 7 * MB, "new": 9 * MB}


def test_failed_delete_keeps_the_usage_record(env):
    db, ws = env
    run = pipeline_run(ws, "a", "b")
    sizes = {"a": 150 * MB, "b": 150 * MB}
    deleted = []

    def delete(key):
        if key == "b":
            raise RuntimeError("storage unavailable")
        deleted.append(key)

    event = worker_limits.settle_pipeline_outputs(db, run=run, limits=LIMITS, size_of=sizes.get, delete_dataset=delete)
    assert event["event"] == "failed"
    assert event["error_type"] == "StorageLimitExceeded"
    assert deleted == ["a"]
    assert usage(db) == {"b": 150 * MB}


def test_all_deletes_succeed_removes_usage(env):
    db, ws = env
    run = pipeline_run(ws, "a")
    event = worker_limits.settle_pipeline_outputs(
        db, run=run, limits=LIMITS, size_of={"a": 150 * MB}.get, delete_dataset=lambda key: None
    )
    assert event["event"] == "failed"
    assert usage(db) == {}


def test_delete_dataset_raises_when_engine_reports_failure(monkeypatch):
    engine = SimpleNamespace(data_resource=SimpleNamespace(delete=lambda key, bucket: iter([{"event": "failed", "error": "nope"}])))
    with pytest.raises(RuntimeError, match="nope"):
        processor._delete_dataset(engine, "b", "k")


def test_delete_dataset_raises_on_empty_result():
    engine = SimpleNamespace(data_resource=SimpleNamespace(delete=lambda key, bucket: iter([])))
    with pytest.raises(RuntimeError):
        processor._delete_dataset(engine, "b", "k")


def test_delete_dataset_accepts_success():
    engine = SimpleNamespace(data_resource=SimpleNamespace(delete=lambda key, bucket: iter([{"event": "completed"}])))
    processor._delete_dataset(engine, "b", "k")


def db_error():
    return OperationalError("stmt", {}, Exception("connection lost"))


EVENT = {"event": "completed", "ts": "2026-01-01T00:00:00+00:00"}


def apply(monkeypatch, outcomes):
    calls = iter(outcomes)

    def verify(*args, **kwargs):
        outcome = next(calls)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr(processor, "_verify_completion_limits", verify)
    db = MagicMock()
    run = SimpleNamespace(id=uuid.uuid4())
    return processor._apply_completion_limits(MagicMock(), db, run, LIMITS, EVENT), db


def test_limits_pass_through_when_ok(monkeypatch):
    result, _ = apply(monkeypatch, [None])
    assert result == EVENT


def test_limits_violation_replaces_event(monkeypatch):
    violation = {"event": "failed", "error": "too big"}
    result, _ = apply(monkeypatch, [violation])
    assert result is violation


def test_limits_retry_once_on_database_error(monkeypatch):
    result, db = apply(monkeypatch, [db_error(), None])
    assert result == EVENT
    db.rollback.assert_called_once()


def test_limits_database_error_twice_is_flagged(monkeypatch):
    result, _ = apply(monkeypatch, [db_error(), db_error()])
    assert result["event"] == "completed"
    assert result["warning"] == "Plan limits could not be verified for this run"


def test_limits_other_errors_do_not_retry_but_are_flagged(monkeypatch):
    result, _ = apply(monkeypatch, [RuntimeError("boom")])
    assert result["warning"] == "Plan limits could not be verified for this run"


def test_import_usage_failure_does_not_fail_the_run(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("db down")

    monkeypatch.setattr(processor, "upsert_resource_usage", boom)
    db = MagicMock()
    run = SimpleNamespace(workspace_id=uuid.uuid4(), spec={"key": "k", "size_bytes": 5}, status="running")
    processor._record_import_usage(db, run, "r1", "completed")
    db.rollback.assert_called_once()
    assert run.status == "completed"


def test_import_usage_success_records_row(env):
    db, ws = env
    run = SimpleNamespace(workspace_id=ws.id, spec={"key": "k", "size_bytes": 5}, status="completed")
    processor._record_import_usage(db, run, "r1", "completed")
    db.commit()
    assert usage(db) == {"k": 5}
