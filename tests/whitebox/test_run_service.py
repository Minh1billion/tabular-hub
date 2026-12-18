import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.exceptions import ActiveRunLimitExceededError, ConflictError
from app.modules.resources import service as rs
from app.modules.run import service as run_service
from app.modules.run.models import Run
from app.modules.run.schemas import RunRead
from app.modules.workspace.models import Workspace

from factories import make_owner, make_workspace


def _db_returning(existing):
    db = MagicMock()
    db.commit.side_effect = IntegrityError("insert", {}, Exception("dup"))
    db.query.return_value.filter.return_value.first.return_value = existing
    return db


def _replay(existing, spec, kind="pipeline"):
    workspace = SimpleNamespace(id=uuid.uuid4())
    return run_service.create_run(_db_returning(existing), workspace=workspace, spec=spec, idempotency_key="k", kind=kind)


@pytest.mark.test_id("WB-155")
def test_same_key_same_spec_returns_existing():
    existing = SimpleNamespace(kind="pipeline", spec={"nodes": [1], "edges": []}, status="queued")
    assert _replay(existing, {"edges": [], "nodes": [1]}) is existing


@pytest.mark.test_id("WB-156")
def test_same_key_different_spec_conflicts():
    existing = SimpleNamespace(kind="pipeline", spec={"nodes": [1]}, status="queued")
    with pytest.raises(ConflictError):
        _replay(existing, {"nodes": [2]})


@pytest.mark.test_id("WB-157")
def test_same_key_different_kind_conflicts():
    existing = SimpleNamespace(kind="export", spec={"key": "a", "format": "csv"}, status="queued")
    with pytest.raises(ConflictError):
        _replay(existing, {"key": "a", "format": "csv"}, kind="import")


@pytest.mark.test_id("WB-158")
def test_staging_key_and_size_ignored_in_comparison():
    existing = SimpleNamespace(
        kind="export", spec={"key": "a", "format": "csv", "staging_key": "old", "size_bytes": 5}, status="queued"
    )
    assert _replay(existing, {"key": "a", "format": "csv", "staging_key": "new"}, kind="export") is existing


@pytest.fixture
def presign_env(monkeypatch):
    limits = {"max_resource_size_bytes": 100, "max_total_storage_bytes": 1000}
    ns = SimpleNamespace(run=None, presigned=[])
    monkeypatch.setattr(rs.billing_service, "get_plan_limits", lambda db, owner_id: limits)
    monkeypatch.setattr(rs.billing_service, "get_storage_used", lambda db, owner_id: 0)
    monkeypatch.setattr(rs.staging, "new_key", lambda ws, filename: "fresh-key")
    monkeypatch.setattr(rs.staging, "presign_post", lambda key, size: ns.presigned.append(key) or {"url": "u", "fields": {}})
    monkeypatch.setattr(rs.run_service, "create_run", lambda db, **kw: ns.run)
    return ns


def _presign():
    return rs.presign_upload(
        MagicMock(),
        workspace=SimpleNamespace(id=uuid.uuid4(), owner_id=uuid.uuid4()),
        key="a",
        filename="data.csv",
        format="csv",
        overwrite=False,
        idempotency_key="k",
        content_length=10,
    )


@pytest.mark.test_id("WB-159")
def test_presign_retry_reuses_original_staging_key(presign_env):
    presign_env.run = SimpleNamespace(status="pending_upload", spec={"staging_key": "original-key"})
    _, _, staging_key = _presign()
    assert staging_key == "original-key"
    assert presign_env.presigned == ["original-key"]


@pytest.mark.test_id("WB-160")
def test_presign_after_upload_confirmed_conflicts(presign_env):
    presign_env.run = SimpleNamespace(status="queued", spec={"staging_key": "original-key"})
    with pytest.raises(ConflictError):
        _presign()
    assert presign_env.presigned == []


def create(db, ws, key=None, spec=None, kind="pipeline", status="queued", max_active=2):
    return run_service.create_run(
        db,
        workspace=ws,
        spec=spec if spec is not None else {"nodes": [key]},
        idempotency_key=key or str(uuid.uuid4()),
        kind=kind,
        status=status,
        max_active=max_active,
    )


@pytest.mark.test_id("WB-161")
def test_allows_up_to_limit_then_rejects(db):
    ws = make_workspace(db)
    create(db, ws)
    create(db, ws)
    with pytest.raises(ActiveRunLimitExceededError) as exc:
        create(db, ws)
    assert exc.value.status_code == 429
    assert exc.value.code == "active_run_limit_exceeded"
    assert db.query(Run).count() == 2


@pytest.mark.test_id("WB-162")
@pytest.mark.parametrize("status", ["running", "cancelling"])
def test_running_and_cancelling_count_as_active(db, status):
    ws = make_workspace(db)
    create(db, ws, status=status, max_active=None)
    with pytest.raises(ActiveRunLimitExceededError):
        create(db, ws, max_active=1)


@pytest.mark.test_id("WB-163")
@pytest.mark.parametrize("status", ["completed", "pending_upload"])
def test_finished_or_pending_runs_do_not_count(db, status):
    ws = make_workspace(db)
    create(db, ws, status=status, max_active=None)
    create(db, ws, max_active=1)


@pytest.mark.test_id("WB-164")
@pytest.mark.parametrize("kind", ["import", "export"])
def test_non_pipeline_kinds_do_not_count(db, kind):
    ws = make_workspace(db)
    create(db, ws, kind=kind, max_active=None)
    create(db, ws, max_active=1)


@pytest.mark.test_id("WB-165")
def test_limit_is_per_owner_across_workspaces(db):
    owner = make_owner(db)
    ws_a, ws_b = make_workspace(db, owner), make_workspace(db, owner)
    other = make_workspace(db)
    create(db, ws_a, max_active=2)
    create(db, ws_b, max_active=2)
    create(db, other, max_active=2)  # another owner is unaffected
    with pytest.raises(ActiveRunLimitExceededError):
        create(db, ws_a, max_active=2)


@pytest.mark.test_id("WB-166")
def test_replay_at_limit_returns_existing_run(db):
    ws = make_workspace(db)
    first = create(db, ws, key="k1", max_active=1)
    again = create(db, ws, key="k1", max_active=1)
    assert again.id == first.id
    assert db.query(Run).count() == 1


@pytest.mark.test_id("WB-167")
def test_replay_with_different_spec_conflicts_even_at_limit(db):
    ws = make_workspace(db)
    create(db, ws, key="k1", spec={"nodes": [1]}, max_active=1)
    with pytest.raises(ConflictError):
        create(db, ws, key="k1", spec={"nodes": [2]}, max_active=1)

BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)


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


@pytest.mark.test_id("WB-168")
def test_position_follows_fifo_order(db, workspace):
    first, second, third = (add_run(db, workspace, offset=o) for o in (0, 10, 20))
    run_service.annotate_queue_info(db, [third, first, second])
    assert [first.queue_position, second.queue_position, third.queue_position] == [1, 2, 3]


@pytest.mark.test_id("WB-169")
def test_position_counts_all_kinds_and_other_workspaces(db, workspace):
    other = Workspace(name="o", owner_id=workspace.owner_id)
    db.add(other)
    db.commit()
    add_run(db, other, kind="import", offset=0)
    add_run(db, workspace, kind="export", offset=5)
    mine = add_run(db, workspace, kind="pipeline", offset=10)
    run_service.annotate_queue_info(db, [mine])
    assert mine.queue_position == 3


@pytest.mark.test_id("WB-170")
def test_ties_are_broken_deterministically(db, workspace):
    runs = [add_run(db, workspace, offset=0) for _ in range(4)]
    run_service.annotate_queue_info(db, runs)
    assert sorted(run.queue_position for run in runs) == [1, 2, 3, 4]


@pytest.mark.test_id("WB-171")
def test_running_count_includes_running_and_cancelling_only(db, workspace):
    for status in ("running", "cancelling", "completed", "pending_upload"):
        add_run(db, workspace, status=status, offset=0)
    mine = add_run(db, workspace, offset=10)
    run_service.annotate_queue_info(db, [mine])
    assert mine.queue_position == 1
    assert mine.running_count == 2


@pytest.mark.test_id("WB-172")
def test_non_queued_runs_are_not_annotated(db, workspace):
    done = add_run(db, workspace, status="completed")
    queued = add_run(db, workspace, offset=10)
    run_service.annotate_queue_info(db, [done, queued])
    payload = RunRead.model_validate(done)
    assert payload.queue_position is None
    assert payload.running_count is None
    assert RunRead.model_validate(queued).queue_position == 1
