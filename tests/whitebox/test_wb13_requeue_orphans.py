import uuid
from datetime import datetime, timedelta, timezone

import fakeredis
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth.models import User
from app.billing import models as billing_models  # noqa: F401
from app.config import settings
from app.core import queue
from app.database import Base
from app.resources import models as resources_models  # noqa: F401
from app.run.models import Run
from app.worker import watchdog
from app.workspace.models import Workspace


@pytest.fixture()
def redis_client(monkeypatch):
    client = fakeredis.FakeRedis(decode_responses=True)
    monkeypatch.setattr(queue, "_client", client)
    return client


@pytest.fixture()
def db():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, autoflush=False)()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture()
def workspace(db):
    user = User(email=f"{uuid.uuid4().hex}@t.invalid", display_name="t")
    db.add(user)
    db.commit()
    ws = Workspace(name="w", owner_id=user.id)
    db.add(ws)
    db.commit()
    return ws


def add_run(db, workspace, status="queued", age_seconds=300, kind="pipeline"):
    updated_at = datetime.now(timezone.utc) - timedelta(seconds=age_seconds)
    run = Run(
        workspace_id=workspace.id,
        kind=kind,
        spec={},
        status=status,
        idempotency_key=str(uuid.uuid4()),
        updated_at=updated_at,
    )
    db.add(run)
    db.commit()
    return str(run.id)


def stream_run_ids(client):
    return [fields["run_id"] for _, fields in client.xrange(settings.RUN_QUEUE_STREAM)]


def test_enqueue_sets_marker_with_ttl(redis_client):
    queue.enqueue_run("r1")
    assert redis_client.exists("run:enqueued:r1") == 1
    assert 0 < redis_client.ttl("run:enqueued:r1") <= settings.RUN_ENQUEUE_MARKER_TTL_SECONDS
    assert stream_run_ids(redis_client) == ["r1"]


def test_requeue_if_unmarked_enqueues_once(redis_client):
    assert queue.requeue_if_unmarked("r1") is True
    assert queue.requeue_if_unmarked("r1") is False
    assert stream_run_ids(redis_client) == ["r1"]


def test_requeue_skips_when_marker_exists(redis_client):
    queue.enqueue_run("r1")
    assert queue.requeue_if_unmarked("r1") is False
    assert stream_run_ids(redis_client) == ["r1"]


def test_requeue_releases_marker_when_xadd_fails(redis_client, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("redis down")

    monkeypatch.setattr(redis_client, "xadd", boom)
    with pytest.raises(RuntimeError):
        queue.requeue_if_unmarked("r1")
    assert redis_client.exists("run:enqueued:r1") == 0


def test_sweep_requeues_old_unmarked_queued_run(db, workspace, redis_client):
    run_id = add_run(db, workspace)
    assert watchdog.requeue_orphaned_runs(db) == [run_id]
    assert stream_run_ids(redis_client) == [run_id]


def test_sweep_is_idempotent(db, workspace, redis_client):
    run_id = add_run(db, workspace)
    watchdog.requeue_orphaned_runs(db)
    assert watchdog.requeue_orphaned_runs(db) == []
    assert stream_run_ids(redis_client) == [run_id]


def test_sweep_skips_runs_within_grace(db, workspace, redis_client):
    add_run(db, workspace, age_seconds=settings.RUN_REQUEUE_GRACE_SECONDS - 30)
    assert watchdog.requeue_orphaned_runs(db) == []
    assert stream_run_ids(redis_client) == []


def test_sweep_skips_marked_runs(db, workspace, redis_client):
    run_id = add_run(db, workspace)
    queue.enqueue_run(run_id)
    assert watchdog.requeue_orphaned_runs(db) == []
    assert stream_run_ids(redis_client) == [run_id]


@pytest.mark.parametrize("status", ["pending_upload", "running", "cancelling", "completed", "failed", "cancelled"])
def test_sweep_ignores_other_statuses(db, workspace, redis_client, status):
    add_run(db, workspace, status=status)
    assert watchdog.requeue_orphaned_runs(db) == []
    assert stream_run_ids(redis_client) == []


def test_sweep_covers_import_and_export_kinds(db, workspace, redis_client):
    ids = {add_run(db, workspace, kind=kind) for kind in ("import", "export")}
    assert set(watchdog.requeue_orphaned_runs(db)) == ids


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


def test_ack_removes_message_from_stream(redis_client):
    queue.ensure_group()
    queue.enqueue_run("r1")
    queue.enqueue_run("r2")
    messages = queue.read_tasks("c1", count=1, block_ms=10)
    queue.ack(messages[0][0])
    assert stream_run_ids(redis_client) == ["r2"]
    assert redis_client.xpending(settings.RUN_QUEUE_STREAM, queue.GROUP)["pending"] == 0


def test_unacked_messages_stay_in_stream(redis_client):
    queue.ensure_group()
    queue.enqueue_run("r1")
    queue.read_tasks("c1", count=1, block_ms=10)
    assert stream_run_ids(redis_client) == ["r1"]
