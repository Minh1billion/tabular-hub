import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth.models import User
from app.billing import models as billing_models  # noqa: F401
from app.database import Base
from app.resources import models as resources_models  # noqa: F401
from app.run import service as run_service
from app.run.models import Run
from app.run.schemas import RunRead
from app.workspace.models import Workspace

BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)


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


def add_run(db, workspace, status="queued", offset=0, kind="pipeline"):
    run = Run(
        workspace_id=workspace.id,
        kind=kind,
        spec={},
        status=status,
        idempotency_key=str(uuid.uuid4()),
        updated_at=BASE + timedelta(seconds=offset),
    )
    db.add(run)
    db.commit()
    return run


def test_position_follows_fifo_order(db, workspace):
    first = add_run(db, workspace, offset=0)
    second = add_run(db, workspace, offset=10)
    third = add_run(db, workspace, offset=20)
    run_service.annotate_queue_info(db, [third, first, second])
    assert [first.queue_position, second.queue_position, third.queue_position] == [1, 2, 3]


def test_counts_all_kinds_ahead(db, workspace):
    add_run(db, workspace, kind="import", offset=0)
    add_run(db, workspace, kind="export", offset=5)
    mine = add_run(db, workspace, kind="pipeline", offset=10)
    run_service.annotate_queue_info(db, [mine])
    assert mine.queue_position == 3


def test_counts_runs_of_other_workspaces(db, workspace):
    other = Workspace(name="o", owner_id=workspace.owner_id)
    db.add(other)
    db.commit()
    add_run(db, other, offset=0)
    mine = add_run(db, workspace, offset=10)
    run_service.annotate_queue_info(db, [mine])
    assert mine.queue_position == 2


def test_ties_are_broken_deterministically(db, workspace):
    runs = [add_run(db, workspace, offset=0) for _ in range(4)]
    run_service.annotate_queue_info(db, runs)
    assert sorted(run.queue_position for run in runs) == [1, 2, 3, 4]


def test_running_count_includes_running_and_cancelling_only(db, workspace):
    add_run(db, workspace, status="running", offset=0)
    add_run(db, workspace, status="cancelling", offset=0)
    add_run(db, workspace, status="completed", offset=0)
    add_run(db, workspace, status="pending_upload", offset=0)
    mine = add_run(db, workspace, offset=10)
    run_service.annotate_queue_info(db, [mine])
    assert mine.queue_position == 1
    assert mine.running_count == 2


def test_non_queued_runs_are_not_annotated(db, workspace):
    done = add_run(db, workspace, status="completed")
    queued = add_run(db, workspace, offset=10)
    run_service.annotate_queue_info(db, [done, queued])
    payload = RunRead.model_validate(done)
    assert payload.queue_position is None
    assert payload.running_count is None
    assert RunRead.model_validate(queued).queue_position == 1


def test_no_queries_when_nothing_is_queued(db, workspace):
    done = add_run(db, workspace, status="running")
    assert run_service.annotate_queue_info(db, [done]) == [done]
    assert not hasattr(done, "queue_position")


def test_position_drops_when_run_ahead_leaves_queue(db, workspace):
    first = add_run(db, workspace, offset=0)
    second = add_run(db, workspace, offset=10)
    first.status = "running"
    db.commit()
    run_service.annotate_queue_info(db, [second])
    assert second.queue_position == 1
    assert second.running_count == 1
