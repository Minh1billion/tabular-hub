import uuid

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth.models import User
from app.billing import models as billing_models  # noqa: F401
from app.billing.plans import PLAN_LIMITS
from app.core.exceptions import ActiveRunLimitExceededError, ConflictError
from app.database import Base
from app.resources import models as resources_models  # noqa: F401
from app.run import service as run_service
from app.run.models import Run
from app.workspace.models import Workspace


@pytest.fixture()
def db():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, autoflush=False)()
    yield session
    session.close()
    engine.dispose()


def make_owner(db):
    user = User(email=f"{uuid.uuid4().hex}@t.invalid", display_name="t")
    db.add(user)
    db.commit()
    return user


def make_workspace(db, owner):
    ws = Workspace(name="w", owner_id=owner.id)
    db.add(ws)
    db.commit()
    return ws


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


def test_plan_limits_define_active_runs():
    assert [PLAN_LIMITS[t]["max_active_runs"] for t in ("free", "pro", "team")] == [2, 4, 8]


def test_allows_up_to_limit_then_rejects(db):
    ws = make_workspace(db, make_owner(db))
    create(db, ws)
    create(db, ws)
    with pytest.raises(ActiveRunLimitExceededError) as exc:
        create(db, ws)
    assert exc.value.status_code == 429
    assert exc.value.code == "active_run_limit_exceeded"
    assert db.query(Run).count() == 2


@pytest.mark.parametrize("status", ["queued", "running", "cancelling"])
def test_counts_each_active_status(db, status):
    ws = make_workspace(db, make_owner(db))
    create(db, ws, status=status, max_active=None)
    with pytest.raises(ActiveRunLimitExceededError):
        create(db, ws, max_active=1)


@pytest.mark.parametrize("status", ["completed", "failed", "cancelled", "pending_upload"])
def test_ignores_non_active_status(db, status):
    ws = make_workspace(db, make_owner(db))
    create(db, ws, status=status, max_active=None)
    create(db, ws, max_active=1)


@pytest.mark.parametrize("kind", ["import", "export"])
def test_ignores_non_pipeline_kinds(db, kind):
    ws = make_workspace(db, make_owner(db))
    create(db, ws, kind=kind, max_active=None)
    create(db, ws, max_active=1)


def test_limit_is_per_owner_across_workspaces(db):
    owner = make_owner(db)
    ws_a, ws_b = make_workspace(db, owner), make_workspace(db, owner)
    create(db, ws_a, max_active=2)
    create(db, ws_b, max_active=2)
    with pytest.raises(ActiveRunLimitExceededError):
        create(db, ws_a, max_active=2)


def test_other_owners_are_not_affected(db):
    ws_a = make_workspace(db, make_owner(db))
    ws_b = make_workspace(db, make_owner(db))
    create(db, ws_a, max_active=1)
    create(db, ws_b, max_active=1)


def test_replay_at_limit_returns_existing_run(db):
    ws = make_workspace(db, make_owner(db))
    first = create(db, ws, key="k1", max_active=1)
    again = create(db, ws, key="k1", max_active=1)
    assert again.id == first.id
    assert db.query(Run).count() == 1


def test_replay_with_different_spec_conflicts_even_at_limit(db):
    ws = make_workspace(db, make_owner(db))
    create(db, ws, key="k1", spec={"nodes": [1]}, max_active=1)
    with pytest.raises(ConflictError):
        create(db, ws, key="k1", spec={"nodes": [2]}, max_active=1)


def test_no_limit_when_max_active_is_none(db):
    ws = make_workspace(db, make_owner(db))
    for _ in range(5):
        create(db, ws, max_active=None)
    assert db.query(Run).count() == 5
