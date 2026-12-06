import uuid
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.auth import models as auth_models
from app.billing import models as billing_models
from app.billing.plans import PLAN_LIMITS, run_memory_limit_bytes
from app.config import settings
from app.core.resource_store import output_keys
from app.database import Base
from app.resources.models import ResourceUsage
from app.run import models as run_models
from app.workspace import models as workspace_models
from app.worker import limits as worker_limits

MB = 1024 * 1024
LIMITS = {**PLAN_LIMITS["free"], "max_resource_size_bytes": 100 * MB, "max_total_storage_bytes": 300 * MB, "max_export_bytes": 50 * MB}


@pytest.fixture()
def env():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    user = auth_models.User(email="a@example.com", display_name="a")
    db.add(user)
    db.commit()
    workspace = workspace_models.Workspace(name="ws", owner_id=user.id)
    db.add(workspace)
    db.commit()
    run = SimpleNamespace(id=uuid.uuid4(), workspace_id=workspace.id, workspace=workspace, spec=pipeline_spec("out"))
    yield db, run
    db.close()


def pipeline_spec(*keys):
    return {"nodes": [{"id": "n0", "type": "fetch_internal", "params": {"key": "src"}}] + [
        {"id": f"o{i}", "type": "push_internal", "params": {"key": key}} for i, key in enumerate(keys)
    ]}


def settle(db, run, sizes, deleted):
    return worker_limits.settle_pipeline_outputs(
        db, run=run, limits=LIMITS, size_of=sizes.get, delete_dataset=deleted.append
    )


def usage(db):
    return {row.key: row.size_bytes for row in db.query(ResourceUsage).all()}


def test_wb_tc_41_output_keys_only_from_push_nodes():
    spec = pipeline_spec("a", "b", "a")
    spec["nodes"].append({"id": "x", "type": "push_internal", "params": {"key": " "}})
    assert output_keys(spec) == ["a", "b"]


def test_wb_tc_42_output_is_counted_in_storage(env):
    db, run = env
    deleted = []
    assert settle(db, run, {"out": 40 * MB}, deleted) is None
    assert usage(db) == {"out": 40 * MB}
    assert deleted == []


def test_wb_tc_43_rerun_replaces_previous_size(env):
    db, run = env
    settle(db, run, {"out": 40 * MB}, [])
    settle(db, run, {"out": 10 * MB}, [])
    assert usage(db) == {"out": 10 * MB}


def test_wb_tc_44_output_above_dataset_limit_is_removed(env):
    db, run = env
    deleted = []
    event = settle(db, run, {"out": 150 * MB}, deleted)
    assert event["event"] == "failed"
    assert event["error_type"] == "StorageLimitExceeded"
    assert "per-dataset" in event["error"]
    assert deleted == ["out"]
    assert usage(db) == {}


def test_wb_tc_45_output_above_total_storage_is_removed(env):
    db, run = env
    db.add(ResourceUsage(workspace_id=run.workspace_id, key="old", size_bytes=250 * MB))
    db.commit()
    deleted = []
    event = settle(db, run, {"out": 80 * MB}, deleted)
    assert event["error_type"] == "StorageLimitExceeded"
    assert "storage" in event["error"]
    assert deleted == ["out"]
    assert usage(db) == {"old": 250 * MB}


def test_wb_tc_46_missing_output_is_ignored(env):
    db, run = env
    assert settle(db, run, {}, []) is None
    assert usage(db) == {}


def test_wb_tc_47_usage_column_holds_more_than_two_gib(env):
    db, run = env
    big = 3 * 1024 * MB
    db.add(ResourceUsage(workspace_id=run.workspace_id, key="big", size_bytes=big))
    db.commit()
    assert usage(db)["big"] == big
    assert ResourceUsage.__table__.c.size_bytes.type.__class__.__name__ == "BigInteger"


def test_wb_tc_48_export_within_limit_is_kept():
    deleted = []
    assert worker_limits.check_export_size(limits=LIMITS, size_of=lambda: 50 * MB, delete_file=lambda: deleted.append(1)) is None
    assert deleted == []


def test_wb_tc_49_export_above_limit_is_deleted_and_fails():
    deleted = []
    event = worker_limits.check_export_size(limits=LIMITS, size_of=lambda: 51 * MB, delete_file=lambda: deleted.append(1))
    assert event["event"] == "failed"
    assert event["error_type"] == "ExportTooLarge"
    assert deleted == [1]


def test_wb_tc_50_memory_ceiling_caps_plan_limit(monkeypatch):
    limits = {"max_run_memory_bytes": 3 * 1024 * MB}
    monkeypatch.setattr(settings, "RUN_MEMORY_CEILING_MB", 0)
    assert run_memory_limit_bytes(limits) == 3 * 1024 * MB
    monkeypatch.setattr(settings, "RUN_MEMORY_CEILING_MB", 2048)
    assert run_memory_limit_bytes(limits) == 2048 * MB
    monkeypatch.setattr(settings, "RUN_MEMORY_CEILING_MB", 8192)
    assert run_memory_limit_bytes(limits) == 3 * 1024 * MB
