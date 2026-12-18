import uuid
from datetime import datetime, timedelta, timezone

import fakeredis
import pytest

from app.core.config import settings
from app.core import queue
from app.modules.run.models import Run
from app.worker import watchdog


@pytest.fixture()
def redis_client(monkeypatch):
    client = fakeredis.FakeRedis(decode_responses=True)
    monkeypatch.setattr(queue, "_client", client)
    return client


def add_run(db, workspace, status="queued", age_seconds=300, kind="pipeline"):
    run = Run(
        workspace_id=workspace.id,
        kind=kind,
        spec={},
        status=status,
        idempotency_key=str(uuid.uuid4()),
        updated_at=datetime.now(timezone.utc) - timedelta(seconds=age_seconds),
    )
    db.add(run)
    db.commit()
    return str(run.id)


def stream_run_ids(client):
    return [fields["run_id"] for _, fields in client.xrange(settings.RUN_QUEUE_STREAM)]


@pytest.mark.test_id("WB-146")
def test_enqueue_sets_marker_with_ttl(redis_client):
    queue.enqueue_run("r1")
    assert 0 < redis_client.ttl("run:enqueued:r1") <= settings.RUN_ENQUEUE_MARKER_TTL_SECONDS
    assert stream_run_ids(redis_client) == ["r1"]


@pytest.mark.test_id("WB-147")
def test_requeue_if_unmarked_enqueues_once_and_respects_existing_marker(redis_client):
    assert queue.requeue_if_unmarked("r1") is True
    assert queue.requeue_if_unmarked("r1") is False
    queue.enqueue_run("r2")
    assert queue.requeue_if_unmarked("r2") is False
    assert stream_run_ids(redis_client) == ["r1", "r2"]


@pytest.mark.test_id("WB-148")
def test_requeue_releases_marker_when_xadd_fails(redis_client, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("redis down")

    monkeypatch.setattr(redis_client, "xadd", boom)
    with pytest.raises(RuntimeError):
        queue.requeue_if_unmarked("r1")
    assert redis_client.exists("run:enqueued:r1") == 0


@pytest.mark.test_id("WB-149")
def test_sweep_requeues_old_unmarked_run_once(db, workspace, redis_client):
    run_id = add_run(db, workspace)
    assert watchdog.requeue_orphaned_runs(db) == [run_id]
    assert watchdog.requeue_orphaned_runs(db) == []
    assert stream_run_ids(redis_client) == [run_id]


@pytest.mark.test_id("WB-150")
def test_sweep_skips_runs_within_grace(db, workspace, redis_client):
    add_run(db, workspace, age_seconds=settings.RUN_REQUEUE_GRACE_SECONDS - 30)
    assert watchdog.requeue_orphaned_runs(db) == []
    assert stream_run_ids(redis_client) == []


@pytest.mark.test_id("WB-151")
@pytest.mark.parametrize("status", ["pending_upload", "running", "completed"])
def test_sweep_ignores_other_statuses(db, workspace, redis_client, status):
    add_run(db, workspace, status=status)
    assert watchdog.requeue_orphaned_runs(db) == []
    assert stream_run_ids(redis_client) == []


@pytest.mark.test_id("WB-152")
def test_sweep_covers_import_and_export_kinds(db, workspace, redis_client):
    ids = {add_run(db, workspace, kind=kind) for kind in ("import", "export")}
    assert set(watchdog.requeue_orphaned_runs(db)) == ids


@pytest.mark.test_id("WB-153")
def test_sweep_respects_limit_and_continues_after_error(db, workspace, redis_client, monkeypatch):
    first = add_run(db, workspace, age_seconds=600)
    second = add_run(db, workspace, age_seconds=500)
    calls = []

    def flaky(run_id):
        calls.append(run_id)
        if run_id == first:
            raise RuntimeError("boom")
        return True

    monkeypatch.setattr(watchdog, "requeue_if_unmarked", flaky)
    assert watchdog.requeue_orphaned_runs(db) == [second]
    assert calls == [first, second]
    assert watchdog.requeue_orphaned_runs(db, limit=1) == []


@pytest.mark.test_id("WB-154")
def test_ack_removes_only_the_acked_message(redis_client):
    queue.ensure_group()
    queue.enqueue_run("r1")
    queue.enqueue_run("r2")
    messages = queue.read_tasks("c1", count=1, block_ms=10)
    queue.ack(messages[0][0])
    assert stream_run_ids(redis_client) == ["r2"]
    assert redis_client.xpending(settings.RUN_QUEUE_STREAM, queue.GROUP)["pending"] == 0
