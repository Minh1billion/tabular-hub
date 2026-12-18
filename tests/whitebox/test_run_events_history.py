"""Persisted run events are returned in order for replay."""

import pytest
import uuid
from datetime import datetime, timezone

from app.modules.run import service
from app.modules.run.models import Run, RunEvent


def _run(db, workspace, status="completed"):
    run = Run(workspace_id=workspace.id, kind="pipeline", spec={}, status=status, idempotency_key=str(uuid.uuid4()))
    db.add(run)
    db.commit()
    return run


def _event(db, run, attempt, seq, name):
    db.add(RunEvent(run_id=run.id, attempt=attempt, seq=seq, event=name, data={}, ts=datetime.now(timezone.utc)))
    db.commit()


@pytest.mark.test_id("WB-134")
def test_events_are_ordered_by_attempt_then_sequence(db, workspace):
    run = _run(db, workspace)
    for attempt, seq, name in [(2, 1, "started"), (1, 2, "node_done"), (1, 1, "started"), (2, 2, "completed")]:
        _event(db, run, attempt, seq, name)

    events = service.list_run_events(db, run_id=run.id)

    assert [(e.attempt, e.seq) for e in events] == [(1, 1), (1, 2), (2, 1), (2, 2)]


@pytest.mark.test_id("WB-135")
def test_events_of_other_runs_are_not_returned(db, workspace):
    mine, other = _run(db, workspace), _run(db, workspace)
    _event(db, mine, 1, 1, "started")
    _event(db, other, 1, 1, "started")

    assert [e.run_id for e in service.list_run_events(db, run_id=mine.id)] == [mine.id]


@pytest.mark.test_id("WB-136")
def test_run_without_events_has_an_empty_history(db, workspace):
    assert service.list_run_events(db, run_id=_run(db, workspace).id) == []


@pytest.mark.test_id("WB-137")
def test_runs_are_listed_newest_first(db, workspace):
    first = _run(db, workspace)
    second = _run(db, workspace)
    second.created_at = datetime(2999, 1, 1, tzinfo=timezone.utc)
    db.commit()

    ids = [r.id for r in service.list_runs(db, workspace_id=workspace.id)]

    assert ids == [second.id, first.id]
