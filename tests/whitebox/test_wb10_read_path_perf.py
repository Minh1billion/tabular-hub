import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth.models import User
from app.billing import models as billing_models  # noqa: F401
from app.config import settings
from app.core.exceptions import register_exception_handlers
from app.database import Base, engine_options
from app.resources import models as resources_models  # noqa: F401
from app.run import service as run_service
from app.run.models import Run
from app.workspace import service as workspace_service
from app.workspace.models import Workspace


@pytest.fixture()
def db():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, autoflush=False)()
    yield session
    session.close()
    engine.dispose()


def make_workspace(db, updated_at):
    user = User(email=f"{uuid.uuid4().hex}@t.invalid", display_name="t")
    db.add(user)
    db.commit()
    ws = Workspace(name="w", owner_id=user.id, updated_at=updated_at)
    db.add(ws)
    db.commit()
    return ws


def stored_updated_at(db, ws):
    db.expire_all()
    value = db.query(Workspace.updated_at).filter(Workspace.id == ws.id).scalar()
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def test_wb_perf_01_recent_touch_does_not_write(db):
    recent = datetime.now(timezone.utc) - timedelta(seconds=5)
    ws = make_workspace(db, recent)
    before = stored_updated_at(db, ws)
    workspace_service.touch_workspace(db, ws)
    assert stored_updated_at(db, ws) == before


def test_wb_perf_02_stale_touch_updates(db):
    stale = datetime.now(timezone.utc) - timedelta(seconds=settings.WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS + 30)
    ws = make_workspace(db, stale)
    result = workspace_service.touch_workspace(db, ws)
    assert stored_updated_at(db, ws) > stale + timedelta(seconds=settings.WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS)
    assert result is ws
    assert result.updated_at is not None


def test_wb_perf_03_interval_zero_always_touches(db, monkeypatch):
    monkeypatch.setattr(settings, "WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS", 0)
    recent = datetime.now(timezone.utc) - timedelta(seconds=1)
    ws = make_workspace(db, recent)
    workspace_service.touch_workspace(db, ws)
    assert stored_updated_at(db, ws) > recent


def test_wb_perf_04_engine_options_skip_pool_args_for_sqlite():
    assert engine_options("sqlite://") == {}
    assert engine_options("sqlite:///x.db") == {}


def test_wb_perf_05_engine_options_for_postgres():
    opts = engine_options("postgresql://u:p@h/db")
    assert opts["pool_size"] == settings.DB_POOL_SIZE
    assert opts["max_overflow"] == settings.DB_MAX_OVERFLOW
    assert opts["pool_timeout"] == settings.DB_POOL_TIMEOUT_SECONDS
    assert opts["pool_recycle"] == settings.DB_POOL_RECYCLE_SECONDS
    assert opts["pool_pre_ping"] is True


def test_wb_perf_06_pool_timeout_returns_503():
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/boom")
    def boom():
        raise PoolTimeoutError("QueuePool limit of size 20 overflow 20 reached")

    response = TestClient(app).get("/boom")
    assert response.status_code == 503
    assert response.headers["retry-after"] == "1"
    assert response.json()["code"] == "server_busy"


def test_wb_perf_07_list_runs_defers_spec_but_still_works(db):
    ws = make_workspace(db, datetime.now(timezone.utc))
    for i in range(3):
        db.add(Run(workspace_id=ws.id, kind="pipeline", spec={"nodes": [i]}, idempotency_key=f"k{i}"))
    db.commit()
    db.expire_all()
    runs = run_service.list_runs(db, workspace_id=ws.id, limit=2)
    assert len(runs) == 2
    assert "spec" in inspect(runs[0]).unloaded
    assert runs[0].spec is not None  # lazy load still works if someone needs it


def test_wb_perf_08_indexes_declared():
    run_indexes = {i.name for i in Run.__table__.indexes}
    assert {"ix_runs_workspace_created_at", "ix_runs_workspace_kind_created_at"} <= run_indexes
    assert any(i.name == "ix_workspaces_owner_id" for i in Workspace.__table__.indexes)
