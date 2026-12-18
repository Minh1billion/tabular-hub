import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from sqlalchemy import func
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.modules.billing.plans import PLAN_LIMITS
from app.modules.resources.models import ResourceUsage
from app.modules.run.models import Run, RunEvent
from app.worker import processor


SPEC = {"nodes": []}


class FakeHeartbeat:
    lost = False

    def __init__(self, run_id, attempt):
        self.run_id, self.attempt = run_id, attempt

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def now():
    return datetime.now(timezone.utc)


def ev(name, **data):
    return {"event": name, "ts": now().isoformat(), **data}


def make_run(db, workspace, status="queued", kind="pipeline", spec=None, attempt=1, heartbeat_age=None):
    run = Run(
        workspace_id=workspace.id,
        kind=kind,
        spec=SPEC if spec is None else spec,
        status=status,
        attempt=attempt,
        idempotency_key=str(uuid.uuid4()),
        heartbeat_at=None if heartbeat_age is None else now() - timedelta(seconds=heartbeat_age),
    )
    db.add(run)
    db.commit()
    return run


def reload(db, run):
    db.expire_all()
    return db.get(Run, run.id)


def persisted(db, run):
    db.expire_all()
    rows = db.query(RunEvent).filter_by(run_id=run.id).order_by(RunEvent.attempt, RunEvent.seq).all()
    return [(row.seq, row.event, row.data) for row in rows]


@pytest.fixture()
def env(db, monkeypatch):
    sessions = sessionmaker(bind=db.get_bind(), autoflush=False)
    published, workspace_events, cleared, staged_deletes = [], [], [], []
    lifecycle = SimpleNamespace(engine=object(), touched=[])
    lifecycle.touch_bucket = lifecycle.touched.append

    monkeypatch.setattr(processor, "SessionLocal", sessions)
    monkeypatch.setattr(processor, "RunHeartbeat", FakeHeartbeat)
    monkeypatch.setattr(FakeHeartbeat, "lost", False)
    monkeypatch.setattr(processor, "publish_event", lambda run_id, event: published.append(event))
    monkeypatch.setattr(processor, "publish_workspace_event", lambda ws, event: workspace_events.append((ws, event)))
    monkeypatch.setattr(processor, "clear_cancel", cleared.append)
    monkeypatch.setattr(processor.staging, "delete", staged_deletes.append)
    monkeypatch.setattr(processor.billing_service, "get_plan_limits", lambda db, owner_id: dict(PLAN_LIMITS["free"]))
    original_verify = processor._verify_completion_limits
    monkeypatch.setattr(processor, "_verify_completion_limits", lambda *args, **kwargs: None)

    def feed(*events, error=None, after=None):
        def stream(*args, **kwargs):
            yield from events
            if after:
                after()
            if error:
                raise error

        monkeypatch.setattr(processor, "_run_events", stream)

    unexpected_executions = []

    def forbid_execution():
        def stream(*args, **kwargs):
            unexpected_executions.append(True)
            return iter(())

        monkeypatch.setattr(processor, "_run_events", stream)

    yield SimpleNamespace(
        sessions=sessions,
        published=published,
        workspace_events=workspace_events,
        cleared=cleared,
        staged_deletes=staged_deletes,
        lifecycle=lifecycle,
        feed=feed,
        forbid_execution=forbid_execution,
        original_verify=original_verify,
        monkeypatch=monkeypatch,
    )
    assert unexpected_executions == [], "a run that must be skipped was executed"


@pytest.mark.test_id("WB-226")
def test_unknown_run_is_acknowledged_without_executing(db, env):
    env.forbid_execution()
    assert processor.process_task(env.lifecycle, str(uuid.uuid4())) is True
    assert env.published == []


@pytest.mark.test_id("WB-227")
@pytest.mark.parametrize("status", ["completed", "failed", "cancelled"])
def test_terminal_runs_are_left_alone(db, env, workspace, status):
    run = make_run(db, workspace, status=status)
    env.forbid_execution()
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    reloaded = reload(db, run)
    assert (reloaded.status, reloaded.attempt) == (status, 1)


@pytest.mark.test_id("WB-228")
def test_a_run_owned_by_another_worker_is_not_executed_again(db, env, workspace):
    run = make_run(db, workspace, status="running", heartbeat_age=1)
    env.forbid_execution()
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    reloaded = reload(db, run)
    assert (reloaded.status, reloaded.attempt) == ("running", 1)
    assert persisted(db, run) == [] and env.published == []


@pytest.mark.test_id("WB-229")
def test_pipeline_run_is_persisted_published_and_completed(db, env, workspace):
    run = make_run(db, workspace)
    env.feed(
        ev("compiled", data={"execution_id": "exec-1"}),
        ev("node_progress", node_id="n1", rows_processed=1, rows_total=10),
        ev("completed"),
    )
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    reloaded = reload(db, run)
    assert (reloaded.status, reloaded.attempt, reloaded.execution_id) == ("completed", 2, "exec-1")
    assert reloaded.started_at is not None and reloaded.heartbeat_at is not None
    assert [(seq, name) for seq, name, _ in persisted(db, run)] == [(0, "compiled"), (1, "node_progress"), (2, "completed")]
    assert [event["event"] for event in env.published] == ["compiled", "node_progress", "completed"]
    assert env.workspace_events == [
        (workspace.id, {"type": "resource.changed", "action": "created", "key": ""})
    ]
    assert env.lifecycle.touched == [str(workspace.id)]
    assert env.cleared == [str(run.id)]


@pytest.mark.test_id("WB-230")
def test_progress_events_are_throttled_in_the_database_but_always_published(db, env, workspace):
    run = make_run(db, workspace)
    env.feed(
        ev("node_progress", node_id="n1", rows_processed=1, rows_total=1000),
        ev("node_progress", node_id="n1", rows_processed=2, rows_total=1000),
        ev("completed"),
    )
    processor.process_task(env.lifecycle, str(run.id))
    assert [name for _, name, _ in persisted(db, run)] == ["node_progress", "completed"]
    assert len(env.published) == 3


@pytest.mark.test_id("WB-231")
def test_completed_import_records_usage_and_cleans_up_the_staged_file(db, env, workspace):
    spec = {"key": "sales", "size_bytes": 1234, "staging_key": "ws/abc-sales.csv", "format": "csv"}
    run = make_run(db, workspace, kind="import", spec=spec)
    env.monkeypatch.setattr(processor, "_verify_completion_limits", MagicMock(side_effect=AssertionError))
    env.feed(ev("completed"))
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    usage = db.query(ResourceUsage).filter_by(workspace_id=workspace.id, key="sales").one()
    assert usage.size_bytes == 1234
    assert env.workspace_events == [(workspace.id, {"type": "resource.changed", "action": "imported", "key": "sales"})]
    assert env.staged_deletes == ["ws/abc-sales.csv"]
    assert reload(db, run).status == "completed"


@pytest.mark.test_id("WB-232")
def test_completed_export_is_checked_against_plan_limits_without_notifying(db, env, workspace):
    run = make_run(db, workspace, kind="export", spec={"key": "k", "format": "csv", "staging_key": "ws/x.csv"})
    checked = MagicMock(return_value=None)
    env.monkeypatch.setattr(processor, "_verify_completion_limits", checked)
    env.feed(ev("completed"))
    processor.process_task(env.lifecycle, str(run.id))
    assert checked.call_count == 1 and checked.call_args.args[2].kind == "export"
    assert env.workspace_events == []
    assert env.staged_deletes == []
    assert reload(db, run).status == "completed"


@pytest.mark.test_id("WB-233")
def test_result_over_plan_limits_is_turned_into_a_failure(db, env, workspace):
    run = make_run(db, workspace)
    over_limit = ev("failed", error="too big", error_type="StorageLimitExceeded")
    env.monkeypatch.setattr(processor, "_verify_completion_limits", lambda *a, **k: over_limit)
    env.feed(ev("completed"))
    processor.process_task(env.lifecycle, str(run.id))
    assert reload(db, run).status == "failed"
    assert persisted(db, run)[-1][1:] == ("failed", over_limit)
    assert env.published[-1] == over_limit
    assert env.workspace_events == []


@pytest.mark.test_id("WB-234")
def test_unverifiable_limits_do_not_fail_the_run_but_are_flagged(db, env, workspace):
    run = make_run(db, workspace)
    env.monkeypatch.setattr(processor, "_verify_completion_limits", MagicMock(side_effect=RuntimeError("engine down")))
    env.feed(ev("completed"))
    processor.process_task(env.lifecycle, str(run.id))
    assert reload(db, run).status == "completed"
    assert "could not be verified" in persisted(db, run)[-1][2]["warning"]


@pytest.mark.test_id("WB-235")
def test_publishing_the_resource_notification_never_fails_the_run(db, env, workspace):
    run = make_run(db, workspace)

    def boom(*args):
        raise RuntimeError("redis down")

    env.monkeypatch.setattr(processor, "publish_workspace_event", boom)
    env.feed(ev("completed"))
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    assert reload(db, run).status == "completed"


# --- process_task: abnormal endings ----------------------------------------------------------------------------------


@pytest.mark.test_id("WB-236")
def test_engine_crash_marks_the_run_failed_with_the_exception(db, env, workspace):
    run = make_run(db, workspace)
    env.feed(ev("compiled", data={"execution_id": "e"}), error=ValueError("boom"))
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    reloaded = reload(db, run)
    assert reloaded.status == "failed"
    _, name, data = persisted(db, run)[-1]
    assert (name, data["error"], data["error_type"]) == ("failed", "boom", "ValueError")
    assert env.published[-1]["event"] == "failed"


@pytest.mark.test_id("WB-237")
def test_stream_without_terminal_event_is_a_failure(db, env, workspace):
    run = make_run(db, workspace)
    env.feed(ev("compiled", data={"execution_id": "e"}))
    processor.process_task(env.lifecycle, str(run.id))
    assert reload(db, run).status == "failed"
    assert persisted(db, run)[-1][2]["error_type"] == "MissingTerminalEvent"


@pytest.mark.test_id("WB-238")
def test_stream_that_ends_while_cancelling_is_finalized_as_cancelled(db, env, workspace):
    run = make_run(db, workspace)

    def request_cancel():
        other = env.sessions()
        other.query(Run).filter(Run.id == run.id).update({"status": "cancelling"})
        other.commit()
        other.close()

    env.feed(ev("compiled", data={"execution_id": "e"}), after=request_cancel)
    processor.process_task(env.lifecycle, str(run.id))
    reloaded = reload(db, run)
    assert reloaded.status == "cancelled" and reloaded.cancelled_at is not None


@pytest.mark.test_id("WB-239")
def test_run_taken_away_from_this_worker_is_abandoned_untouched(db, env, workspace):
    run = make_run(db, workspace)
    env.monkeypatch.setattr(FakeHeartbeat, "lost", True)
    env.feed(ev("compiled", data={"execution_id": "e"}), ev("completed"))
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    assert persisted(db, run) == []
    assert reload(db, run).status == "running"


@pytest.mark.test_id("WB-240")
def test_run_exceeding_the_time_limit_is_failed(db, env, workspace):
    run = make_run(db, workspace)
    env.monkeypatch.setattr(settings, "RUN_MAX_SECONDS", -1)
    env.feed(ev("compiled", data={"execution_id": "e"}))
    assert processor.process_task(env.lifecycle, str(run.id)) is True
    assert reload(db, run).status == "failed"
    _, _, data = persisted(db, run)[-1]
    assert data["error_type"] == "RunTimeout" and "time limit" in data["error"]


@pytest.mark.test_id("WB-241")
def test_the_event_stream_is_always_closed(db, env, workspace):
    run = make_run(db, workspace)
    closed = []

    class Stream:
        def __iter__(self):
            yield ev("completed")

        def close(self):
            closed.append(True)

    env.monkeypatch.setattr(processor, "_run_events", lambda *a, **k: Stream())
    processor.process_task(env.lifecycle, str(run.id))
    assert closed == [True]


# --- process_task: redelivered messages ------------------------------------------------------------------------------


@pytest.mark.test_id("WB-242")
def test_redelivery_of_a_run_with_a_live_heartbeat_stays_pending(db, env, workspace):
    run = make_run(db, workspace, status="running", heartbeat_age=1)
    env.forbid_execution()
    assert processor.process_task(env.lifecycle, str(run.id), reclaimed=True) is False
    reloaded = reload(db, run)
    assert (reloaded.status, reloaded.attempt) == ("running", 1)


@pytest.mark.test_id("WB-243")
def test_redelivery_of_a_cancelling_run_with_a_dead_worker_cancels_it(db, env, workspace):
    run = make_run(db, workspace, status="cancelling", heartbeat_age=600)
    env.forbid_execution()
    assert processor.process_task(env.lifecycle, str(run.id), reclaimed=True) is True
    assert reload(db, run).status == "cancelled"


@pytest.mark.test_id("WB-244")
def test_redelivery_gives_up_after_the_maximum_number_of_attempts(db, env, workspace):
    run = make_run(db, workspace, status="running", attempt=settings.RUN_MAX_ATTEMPTS + 1, heartbeat_age=600)
    env.forbid_execution()
    assert processor.process_task(env.lifecycle, str(run.id), reclaimed=True) is True
    assert reload(db, run).status == "failed"
    assert persisted(db, run)[-1][2]["error_type"] == "MaxAttemptsExceeded"


@pytest.mark.test_id("WB-245")
def test_redelivery_takes_over_a_run_whose_worker_died(db, env, workspace):
    run = make_run(db, workspace, status="running", attempt=1, heartbeat_age=600)
    env.feed(ev("completed"))
    assert processor.process_task(env.lifecycle, str(run.id), reclaimed=True) is True
    reloaded = reload(db, run)
    assert (reloaded.status, reloaded.attempt) == ("completed", 2)


# --- finalize_run ----------------------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-246")
def test_finalize_run_records_the_final_event_and_notifies(db, env, workspace):
    run = make_run(db, workspace, status="running")
    assert processor.finalize_run(db, str(run.id), "failed", error="nope") is True
    assert reload(db, run).status == "failed"
    (_, name, data), = persisted(db, run)
    assert (name, data["error"], data["error_type"]) == ("failed", "nope", "RunError")
    assert env.published == [data]
    assert env.cleared == [str(run.id)]


@pytest.mark.test_id("WB-247")
def test_finalize_run_keeps_a_specific_error_type(db, env, workspace):
    run = make_run(db, workspace, status="running")
    processor.finalize_run(db, str(run.id), "failed", error="slow", error_type="RunTimeout")
    assert persisted(db, run)[0][2]["error_type"] == "RunTimeout"


@pytest.mark.test_id("WB-248")
def test_finalize_run_stamps_cancellation_time(db, env, workspace):
    run = make_run(db, workspace, status="cancelling")
    assert processor.finalize_run(db, str(run.id), "cancelled") is True
    reloaded = reload(db, run)
    assert reloaded.status == "cancelled" and reloaded.cancelled_at is not None
    assert "error" not in persisted(db, run)[0][2]


@pytest.mark.test_id("WB-249")
@pytest.mark.parametrize("status", ["completed", "failed", "cancelled"])
def test_finalize_run_never_overwrites_a_finished_run(db, env, workspace, status):
    run = make_run(db, workspace, status=status)
    assert processor.finalize_run(db, str(run.id), "failed", error="late") is False
    assert reload(db, run).status == status
    assert persisted(db, run) == [] and env.published == []


@pytest.mark.test_id("WB-250")
def test_finalize_run_continues_the_event_sequence(db, env, workspace):
    run = make_run(db, workspace, status="running")
    for seq in (0, 1):
        db.add(RunEvent(run_id=run.id, attempt=run.attempt, seq=seq, event="node_progress", data={}, ts=now()))
    db.commit()
    processor.finalize_run(db, str(run.id), "completed")
    assert [seq for seq, _, _ in persisted(db, run)] == [0, 1, 2]


@pytest.mark.test_id("WB-251")
def test_finalize_run_survives_a_failing_publish(db, env, workspace):
    run = make_run(db, workspace, status="running")

    def boom(run_id, event):
        raise RuntimeError("redis down")

    env.monkeypatch.setattr(processor, "publish_event", boom)
    assert processor.finalize_run(db, str(run.id), "completed") is True
    assert reload(db, run).status == "completed"


@pytest.mark.test_id("WB-252")
def test_next_seq_starts_at_zero_and_is_scoped_to_the_attempt(db, workspace):
    run = make_run(db, workspace, status="running", attempt=2)
    assert processor._next_seq(db, run) == 0
    db.add(RunEvent(run_id=run.id, attempt=1, seq=7, event="x", data={}, ts=now()))
    db.add(RunEvent(run_id=run.id, attempt=2, seq=3, event="x", data={}, ts=now()))
    db.commit()
    assert processor._next_seq(db, run) == 4
    assert db.query(func.count(RunEvent.id)).scalar() == 2


# --- cleanup / usage helpers -----------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-253")
def test_cleanup_failures_are_swallowed(env):
    def boom(arg):
        raise RuntimeError("down")

    env.monkeypatch.setattr(processor, "clear_cancel", boom)
    env.monkeypatch.setattr(processor.staging, "delete", boom)
    run = SimpleNamespace(kind="import", spec={"staging_key": "k"})
    processor._cleanup_after_terminal(run, "r1")  # must not raise


@pytest.mark.test_id("WB-254")
def test_cleanup_only_deletes_staged_files_of_imports(env):
    processor._cleanup_after_terminal(SimpleNamespace(kind="export", spec={"staging_key": "k"}), "r1")
    assert env.staged_deletes == []
    processor._cleanup_after_terminal(SimpleNamespace(kind="import", spec={"staging_key": "k"}), "r1")
    assert env.staged_deletes == ["k"]


@pytest.mark.test_id("WB-255")
def test_failed_usage_recording_rolls_back_but_keeps_the_status(env):
    def boom(*args, **kwargs):
        raise RuntimeError("db error")

    env.monkeypatch.setattr(processor, "upsert_resource_usage", boom)
    db = MagicMock()
    run = SimpleNamespace(workspace_id=uuid.uuid4(), spec={"key": "k", "size_bytes": 1}, status="whatever")
    processor._record_import_usage(db, run, "r1", "completed")
    db.rollback.assert_called_once()
    assert run.status == "completed"


# --- plan limit helpers ----------------------------------------------------------------------------------------------


EVENT = {"event": "completed", "ts": "2024-01-01T00:00:00+00:00"}
RUN = SimpleNamespace(id="r1")


def apply_limits(monkeypatch, verify):
    db = MagicMock()
    monkeypatch.setattr(processor, "_verify_completion_limits", verify)
    return processor._apply_completion_limits(None, db, RUN, {}, EVENT), db


@pytest.mark.test_id("WB-256")
def test_limits_pass_the_event_through_when_nothing_is_exceeded(monkeypatch):
    result, db = apply_limits(monkeypatch, lambda *args: None)
    assert result is EVENT
    db.rollback.assert_not_called()


@pytest.mark.test_id("WB-257")
def test_limits_replace_the_event_when_exceeded(monkeypatch):
    failure = {"event": "failed"}
    assert apply_limits(monkeypatch, lambda *args: failure)[0] is failure


@pytest.mark.test_id("WB-258")
def test_limits_retry_once_after_a_database_error(monkeypatch):
    calls = []

    def flaky(*args):
        calls.append(1)
        if len(calls) == 1:
            raise OperationalError("select", {}, Exception("locked"))
        return None

    result, db = apply_limits(monkeypatch, flaky)
    assert result is EVENT and len(calls) == 2
    db.rollback.assert_called_once()


@pytest.mark.test_id("WB-259")
def test_limits_give_up_after_two_database_errors(monkeypatch):
    def always(*args):
        raise SQLAlchemyError("down")

    result, db = apply_limits(monkeypatch, always)
    assert result["warning"] and result["event"] == "completed"
    assert db.rollback.call_count == 2


@pytest.mark.test_id("WB-260")
def test_limits_do_not_retry_unexpected_errors(monkeypatch):
    calls = []

    def broken(*args):
        calls.append(1)
        raise RuntimeError("bug")

    result, db = apply_limits(monkeypatch, broken)
    assert len(calls) == 1 and "warning" in result
    db.rollback.assert_called_once()


@pytest.mark.test_id("WB-261")
def test_pipeline_limit_check_delegates_with_engine_backed_callbacks(env):
    seen = {}

    def fake_settle(db, *, run, limits, size_of, delete_dataset):
        seen["size"] = size_of("out")
        delete_dataset("out")
        return {"event": "failed"}

    deleted = []
    env.monkeypatch.setattr(processor, "settle_pipeline_outputs", fake_settle)
    env.monkeypatch.setattr(processor, "stored_size", lambda engine, ws, key: 99)
    env.monkeypatch.setattr(processor, "_delete_dataset", lambda engine, bucket, key: deleted.append((bucket, key)))
    ws_id = uuid.uuid4()
    run = SimpleNamespace(kind="pipeline", workspace_id=ws_id, spec={})
    lifecycle = SimpleNamespace(engine="ENGINE")
    assert env.original_verify(lifecycle, None, run, {}) == {"event": "failed"}
    assert seen["size"] == 99 and deleted == [(str(ws_id), "out")]


@pytest.mark.test_id("WB-262")
def test_export_limit_check_uses_the_staged_file(env):
    seen = {}

    def fake_check(*, limits, size_of, delete_file):
        seen["size"] = size_of()
        delete_file()
        return None

    deleted = []
    env.monkeypatch.setattr(processor, "check_export_size", fake_check)
    env.monkeypatch.setattr(processor.staging, "size", lambda key: 5)
    env.monkeypatch.setattr(processor.staging, "delete", deleted.append)
    run = SimpleNamespace(kind="export", workspace_id=uuid.uuid4(), spec={"staging_key": "ws/out.csv"})
    assert env.original_verify(SimpleNamespace(engine=None), None, run, {}) is None
    assert seen["size"] == 5 and deleted == ["ws/out.csv"]


@pytest.mark.test_id("WB-263")
@pytest.mark.parametrize(
    "result, message",
    [(None, "no result"), ({"event": "failed", "error": "denied"}, "denied")],
)
def test_delete_dataset_raises_when_the_engine_does_not_confirm(env, result, message):
    env.monkeypatch.setattr(processor, "drain_events", lambda events: result)
    engine = SimpleNamespace(data_resource=SimpleNamespace(delete=lambda key, bucket: iter(())))
    with pytest.raises(RuntimeError, match=message):
        processor._delete_dataset(engine, "bucket", "key")


@pytest.mark.test_id("WB-264")
def test_delete_dataset_accepts_a_completed_result(env):
    env.monkeypatch.setattr(processor, "drain_events", lambda events: {"event": "completed"})
    engine = SimpleNamespace(data_resource=SimpleNamespace(delete=lambda key, bucket: iter(())))
    processor._delete_dataset(engine, "bucket", "key")


# --- execution mode --------------------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-265")
def test_subprocess_mode_passes_the_memory_limit(env):
    captured = {}
    env.monkeypatch.setattr(settings, "RUN_ISOLATION", "subprocess")
    env.monkeypatch.setattr(processor, "run_in_subprocess", lambda **kwargs: captured.update(kwargs) or "stream")
    ws_id = uuid.uuid4()
    run = SimpleNamespace(kind="pipeline", spec={"a": 1}, workspace_id=ws_id)
    env.monkeypatch.setattr(settings, "RUN_SPILL_ENABLED", False)
    assert processor._run_events(None, run, "r1", 123, 456) == "stream"
    assert captured == {
        "run_id": "r1", "kind": "pipeline", "spec": {"a": 1}, "bucket": str(ws_id), "memory_limit_bytes": 123,
        "memory_budget_bytes": None, "spill_limit_bytes": None,
    }


@pytest.mark.test_id("WB-266")
def test_subprocess_mode_passes_the_spill_budgets(env):
    captured = {}
    env.monkeypatch.setattr(settings, "RUN_ISOLATION", "subprocess")
    env.monkeypatch.setattr(settings, "RUN_SPILL_ENABLED", True)
    env.monkeypatch.setattr(settings, "RUN_SPILL_MEMORY_FRACTION", 0.5)
    env.monkeypatch.setattr(processor, "run_in_subprocess", lambda **kwargs: captured.update(kwargs) or "stream")
    run = SimpleNamespace(kind="pipeline", spec={}, workspace_id=uuid.uuid4())
    processor._run_events(None, run, "r1", 1000, 5000)
    assert captured["memory_limit_bytes"] == 1000
    assert captured["memory_budget_bytes"] == 500
    assert captured["spill_limit_bytes"] == 5000


@pytest.mark.test_id("WB-267")
def test_subprocess_mode_without_a_memory_limit_does_not_spill_settings(env):
    captured = {}
    env.monkeypatch.setattr(settings, "RUN_ISOLATION", "subprocess")
    env.monkeypatch.setattr(settings, "RUN_SPILL_ENABLED", True)
    env.monkeypatch.setattr(processor, "run_in_subprocess", lambda **kwargs: captured.update(kwargs) or "stream")
    run = SimpleNamespace(kind="pipeline", spec={}, workspace_id=uuid.uuid4())
    processor._run_events(None, run, "r1", None, 5000)
    assert captured["memory_budget_bytes"] is None and captured["spill_limit_bytes"] is None


@pytest.mark.test_id("WB-268")
def test_in_process_mode_uses_the_shared_engine_and_cancel_flag(env):
    captured = {}
    env.monkeypatch.setattr(settings, "RUN_ISOLATION", "inprocess")
    env.monkeypatch.setattr(processor, "execute_events", lambda **kwargs: captured.update(kwargs) or "stream")
    env.monkeypatch.setattr(processor, "is_cancel_requested", lambda run_id: run_id == "r1")
    lifecycle = object()
    run = SimpleNamespace(kind="export", spec={}, workspace_id=uuid.uuid4())
    assert processor._run_events(lifecycle, run, "r1") == "stream"
    assert captured["lifecycle"] is lifecycle and captured["kind"] == "export"
    assert captured["cancel_check"]() is True
