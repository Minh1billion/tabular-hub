import os
import time
import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from app.modules.billing.plans import PLAN_LIMITS, run_memory_limit_bytes
from app.core.config import settings
from app.core.resource_store import output_keys
from app.modules.resources.models import ResourceUsage
from app.modules.resources.usage import upsert_resource_usage
from app.worker import isolation, processor
from app.worker import limits as worker_limits

from factories import make_workspace

MB = 1024 * 1024
LIMITS = {
    **PLAN_LIMITS["free"],
    "max_resource_size_bytes": 100 * MB,
    "max_total_storage_bytes": 300 * MB,
    "max_export_bytes": 50 * MB,
}


def hog(*, kind, spec, bucket, cancel_check, commit_gate=None):
    block = b"x" * (300 * MB)
    time.sleep(30)
    yield {"event": "completed", "ts": "2026-01-01T00:00:00+00:00", "size": len(block)}


def light(*, kind, spec, bucket, cancel_check, commit_gate=None):
    yield {"event": "completed", "ts": "2026-01-01T00:00:00+00:00"}


def run_isolated(executor, memory_limit_bytes):
    return list(
        isolation.run_in_subprocess(
            run_id="memory-limit",
            kind="pipeline",
            spec={},
            bucket="b",
            max_seconds=60,
            cancel_requested=lambda: False,
            executor=f"test_worker_limits:{executor}",
            memory_limit_bytes=memory_limit_bytes,
        )
    )


needs_proc = pytest.mark.skipif(not os.path.exists("/proc/self/status"), reason="needs Linux /proc")


@pytest.mark.test_id("WB-203")
@needs_proc
def test_run_over_memory_limit_is_killed():
    started = time.monotonic()
    events = run_isolated("hog", 150 * MB)
    assert time.monotonic() - started < 20
    assert [e["event"] for e in events] == ["failed"]
    assert events[0]["error_type"] == "MemoryLimitExceeded"
    assert "150.0 MB" in events[0]["error"]


@pytest.mark.test_id("WB-204")
@needs_proc
@pytest.mark.parametrize("limit", [150 * MB, None])
def test_run_under_or_without_memory_limit_completes(limit):
    assert [e["event"] for e in run_isolated("light", limit)] == ["completed"]


@pytest.mark.test_id("WB-205")
def test_memory_breach_needs_consecutive_polls():
    limit = 1000
    strikes = 0
    for expected in (False, False, True):
        exceeded, strikes = isolation.memory_breach(1100, limit, strikes, 3)
        assert exceeded is expected
    assert strikes == 3


@pytest.mark.test_id("WB-206")
def test_memory_breach_resets_when_back_under_limit():
    _, strikes = isolation.memory_breach(1100, 1000, 0, 3)
    _, strikes = isolation.memory_breach(1100, 1000, strikes, 3)
    exceeded, strikes = isolation.memory_breach(900, 1000, strikes, 3)
    assert (exceeded, strikes) == (False, 0)
    exceeded, strikes = isolation.memory_breach(1100, 1000, strikes, 3)
    assert (exceeded, strikes) == (False, 1)


@pytest.mark.test_id("WB-207")
def test_memory_breach_far_over_limit_kills_immediately():
    exceeded, _ = isolation.memory_breach(1300, 1000, 0, 3)
    assert exceeded is True


@pytest.mark.test_id("WB-208")
def test_memory_breach_unreadable_rss_is_not_a_breach():
    assert isolation.memory_breach(None, 1000, 2, 3) == (False, 0)


@pytest.mark.test_id("WB-209")
def test_memory_ceiling_caps_plan_limit(monkeypatch):
    limits = {"max_run_memory_bytes": 3 * 1024 * MB}
    monkeypatch.setattr(settings, "RUN_MEMORY_CEILING_MB", 0)
    assert run_memory_limit_bytes(limits) == 3 * 1024 * MB
    monkeypatch.setattr(settings, "RUN_MEMORY_CEILING_MB", 2048)
    assert run_memory_limit_bytes(limits) == 2048 * MB
    monkeypatch.setattr(settings, "RUN_MEMORY_CEILING_MB", 8192)
    assert run_memory_limit_bytes(limits) == 3 * 1024 * MB


@pytest.fixture()
def env(db):
    return db, make_workspace(db)


def pipeline_run(workspace, *keys):
    spec = {"nodes": [{"id": "n0", "type": "fetch_internal", "params": {"key": "src"}}] + [
        {"id": f"o{i}", "type": "push_internal", "params": {"key": key}} for i, key in enumerate(keys)
    ]}
    return SimpleNamespace(id=uuid.uuid4(), workspace_id=workspace.id, workspace=workspace, spec=spec)


def settle(db, run, sizes, delete=None):
    deleted = []
    event = worker_limits.settle_pipeline_outputs(
        db, run=run, limits=LIMITS, size_of=sizes.get, delete_dataset=delete or deleted.append
    )
    return event, deleted


def usage(db):
    db.expire_all()
    return {row.key: row.size_bytes for row in db.query(ResourceUsage).all()}


@pytest.mark.test_id("WB-210")
def test_output_keys_only_from_push_nodes():
    def push(i, key):
        return {"id": f"o{i}", "type": "push_internal", "params": {"key": key}}

    spec = {"nodes": [{"id": "n0", "type": "fetch_internal", "params": {"key": "src"}}, push(1, "a"), push(2, "b"), push(3, "a"), push(4, " ")]}
    assert output_keys(spec) == ["a", "b"]


@pytest.mark.test_id("WB-211")
def test_output_is_counted_and_rerun_replaces_previous_size(env):
    db, ws = env
    run = pipeline_run(ws, "out")
    assert settle(db, run, {"out": 40 * MB}) == (None, [])
    assert usage(db) == {"out": 40 * MB}
    settle(db, run, {"out": 10 * MB})
    assert usage(db) == {"out": 10 * MB}


@pytest.mark.test_id("WB-212")
def test_missing_output_is_ignored(env):
    db, ws = env
    assert settle(db, pipeline_run(ws, "out"), {}) == (None, [])
    assert usage(db) == {}


@pytest.mark.test_id("WB-213")
def test_output_above_dataset_limit_is_removed(env):
    db, ws = env
    event, deleted = settle(db, pipeline_run(ws, "out"), {"out": 150 * MB})
    assert event["event"] == "failed"
    assert event["error_type"] == "StorageLimitExceeded"
    assert "per-dataset" in event["error"]
    assert deleted == ["out"]
    assert usage(db) == {}


@pytest.mark.test_id("WB-214")
def test_output_above_total_storage_is_removed(env):
    db, ws = env
    db.add(ResourceUsage(workspace_id=ws.id, key="old", size_bytes=250 * MB))
    db.commit()
    event, deleted = settle(db, pipeline_run(ws, "out"), {"out": 80 * MB})
    assert event["error_type"] == "StorageLimitExceeded"
    assert "storage" in event["error"]
    assert deleted == ["out"]
    assert usage(db) == {"old": 250 * MB}


@pytest.mark.test_id("WB-215")
def test_failed_delete_keeps_the_usage_record(env):
    db, ws = env
    deleted = []

    def delete(key):
        if key == "b":
            raise RuntimeError("storage unavailable")
        deleted.append(key)

    event, _ = settle(db, pipeline_run(ws, "a", "b"), {"a": 150 * MB, "b": 150 * MB}, delete=delete)
    assert event["error_type"] == "StorageLimitExceeded"
    assert deleted == ["a"]
    assert usage(db) == {"b": 150 * MB}


@pytest.mark.test_id("WB-216")
@pytest.mark.parametrize("size, ok", [(50 * MB, True), (51 * MB, False)])
def test_export_size_limit(size, ok):
    deleted = []
    event = worker_limits.check_export_size(limits=LIMITS, size_of=lambda: size, delete_file=lambda: deleted.append(1))
    if ok:
        assert event is None and deleted == []
    else:
        assert event["event"] == "failed"
        assert event["error_type"] == "ExportTooLarge"
        assert deleted == [1]


@pytest.mark.test_id("WB-217")
def test_upsert_inserts_then_updates(env):
    db, ws = env
    upsert_resource_usage(db, workspace_id=ws.id, key="a", size_bytes=10)
    upsert_resource_usage(db, workspace_id=ws.id, key="a", size_bytes=25)
    db.commit()
    assert usage(db) == {"a": 25}


@pytest.mark.test_id("WB-218")
def test_upsert_survives_a_row_inserted_by_another_session(env):
    db, ws = env
    other = sessionmaker(bind=db.get_bind())()
    other.add(ResourceUsage(workspace_id=ws.id, key="a", size_bytes=5))
    other.commit()
    other.close()
    upsert_resource_usage(db, workspace_id=ws.id, key="a", size_bytes=40)
    db.commit()
    assert usage(db) == {"a": 40}


@pytest.mark.test_id("WB-219")
@pytest.mark.parametrize(
    "events, error",
    [
        ([{"event": "failed", "error": "nope"}], "nope"),
        ([], None),
        ([{"event": "completed"}], False),
    ],
)
def test_delete_dataset_result_handling(events, error):
    engine = SimpleNamespace(data_resource=SimpleNamespace(delete=lambda key, bucket: iter(events)))
    if error is False:
        processor._delete_dataset(engine, "b", "k")
    else:
        with pytest.raises(RuntimeError, match=error):
            processor._delete_dataset(engine, "b", "k")


EVENT = {"event": "completed", "ts": "2026-01-01T00:00:00+00:00"}
UNVERIFIED = "Plan limits could not be verified for this run"


def db_error():
    return OperationalError("stmt", {}, Exception("connection lost"))


def apply_limits(monkeypatch, outcomes):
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


@pytest.mark.test_id("WB-220")
def test_limit_violation_replaces_event(monkeypatch):
    violation = {"event": "failed", "error": "too big"}
    result, _ = apply_limits(monkeypatch, [violation])
    assert result is violation


@pytest.mark.test_id("WB-221")
def test_limits_retry_once_on_database_error(monkeypatch):
    result, db = apply_limits(monkeypatch, [db_error(), None])
    assert result == EVENT
    db.rollback.assert_called_once()


@pytest.mark.test_id("WB-222")
def test_limits_database_error_twice_is_flagged(monkeypatch):
    result, _ = apply_limits(monkeypatch, [db_error(), db_error()])
    assert result["event"] == "completed"
    assert result["warning"] == UNVERIFIED


@pytest.mark.test_id("WB-223")
def test_limits_other_errors_do_not_retry_but_are_flagged(monkeypatch):
    result, _ = apply_limits(monkeypatch, [RuntimeError("boom")])
    assert result["warning"] == UNVERIFIED


@pytest.mark.test_id("WB-224")
def test_import_usage_failure_does_not_fail_the_run(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("db down")

    monkeypatch.setattr(processor, "upsert_resource_usage", boom)
    db = MagicMock()
    run = SimpleNamespace(workspace_id=uuid.uuid4(), spec={"key": "k", "size_bytes": 5}, status="running")
    processor._record_import_usage(db, run, "r1", "completed")
    db.rollback.assert_called_once()
    assert run.status == "completed"


@pytest.mark.test_id("WB-225")
def test_import_usage_success_records_row(env):
    db, ws = env
    run = SimpleNamespace(workspace_id=ws.id, spec={"key": "k", "size_bytes": 5}, status="completed")
    processor._record_import_usage(db, run, "r1", "completed")
    db.commit()
    assert usage(db) == {"k": 5}
