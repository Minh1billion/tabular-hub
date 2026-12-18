import pytest
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import inspect
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.modules.run import service as run_service
from app.modules.run.models import Run
from app.modules.workspace import service as workspace_service
from app.modules.workspace.models import Workspace

from factories import make_workspace


def stored_updated_at(db, ws):
    db.expire_all()
    value = db.query(Workspace.updated_at).filter(Workspace.id == ws.id).scalar()
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


@pytest.mark.test_id("WB-117")
def test_recent_touch_does_not_write(db):
    ws = make_workspace(db, updated_at=datetime.now(timezone.utc) - timedelta(seconds=5))
    before = stored_updated_at(db, ws)
    workspace_service.touch_workspace(db, ws)
    assert stored_updated_at(db, ws) == before


@pytest.mark.test_id("WB-118")
def test_stale_touch_updates(db):
    stale = datetime.now(timezone.utc) - timedelta(seconds=settings.WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS + 30)
    ws = make_workspace(db, updated_at=stale)
    result = workspace_service.touch_workspace(db, ws)
    assert result is ws
    assert stored_updated_at(db, ws) > stale + timedelta(seconds=settings.WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS)


@pytest.mark.test_id("WB-119")
def test_pool_timeout_returns_503():
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/boom")
    def boom():
        raise PoolTimeoutError("QueuePool limit of size 20 overflow 20 reached")

    response = TestClient(app).get("/boom")
    assert response.status_code == 503
    assert response.headers["retry-after"] == "1"
    assert response.json()["code"] == "server_busy"


@pytest.mark.test_id("WB-120")
def test_list_runs_defers_spec_but_still_works(db):
    ws = make_workspace(db)
    for i in range(3):
        db.add(Run(workspace_id=ws.id, kind="pipeline", spec={"nodes": [i]}, idempotency_key=f"k{i}"))
    db.commit()
    db.expire_all()
    runs = run_service.list_runs(db, workspace_id=ws.id, limit=2)
    assert len(runs) == 2
    assert "spec" in inspect(runs[0]).unloaded
    assert runs[0].spec is not None
