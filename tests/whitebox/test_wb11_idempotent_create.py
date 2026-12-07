import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.exceptions import ConflictError
from app.resources import service as rs
from app.run import service as run_service

LIMITS = {"max_resource_size_bytes": 100, "max_total_storage_bytes": 1000}


def _db_returning(existing):
    db = MagicMock()
    db.commit.side_effect = IntegrityError("insert", {}, Exception("dup"))
    db.query.return_value.filter.return_value.first.return_value = existing
    return db


def _create(db, spec, kind="pipeline"):
    workspace = SimpleNamespace(id=uuid.uuid4())
    return run_service.create_run(db, workspace=workspace, spec=spec, idempotency_key="k", kind=kind)


def test_same_key_same_spec_returns_existing():
    existing = SimpleNamespace(kind="pipeline", spec={"nodes": [1], "edges": []}, status="queued")
    assert _create(_db_returning(existing), {"edges": [], "nodes": [1]}) is existing


def test_same_key_different_spec_conflicts():
    existing = SimpleNamespace(kind="pipeline", spec={"nodes": [1]}, status="queued")
    with pytest.raises(ConflictError):
        _create(_db_returning(existing), {"nodes": [2]})


def test_same_key_different_kind_conflicts():
    existing = SimpleNamespace(kind="export", spec={"key": "a", "format": "csv"}, status="queued")
    with pytest.raises(ConflictError):
        _create(_db_returning(existing), {"key": "a", "format": "csv"}, kind="import")


def test_staging_key_and_size_ignored_in_comparison():
    existing = SimpleNamespace(
        kind="export", spec={"key": "a", "format": "csv", "staging_key": "old", "size_bytes": 5}, status="queued"
    )
    spec = {"key": "a", "format": "csv", "staging_key": "new"}
    assert _create(_db_returning(existing), spec, kind="export") is existing


@pytest.fixture
def presign_env(monkeypatch):
    ns = SimpleNamespace(run=None, presigned=[])
    monkeypatch.setattr(rs.billing_service, "get_plan_limits", lambda db, owner_id: LIMITS)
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


def test_presign_retry_reuses_original_staging_key(presign_env):
    presign_env.run = SimpleNamespace(status="pending_upload", spec={"staging_key": "original-key"})
    _, _, staging_key = _presign()
    assert staging_key == "original-key"
    assert presign_env.presigned == ["original-key"]


def test_presign_after_upload_confirmed_conflicts(presign_env):
    presign_env.run = SimpleNamespace(status="queued", spec={"staging_key": "original-key"})
    with pytest.raises(ConflictError):
        _presign()
    assert presign_env.presigned == []
