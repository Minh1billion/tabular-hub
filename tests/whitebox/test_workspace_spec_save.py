"""Saving a pipeline spec with optimistic locking."""

import uuid

import pytest

from app.core.exceptions import AppError, SpecConflictError
from app.modules.workspace import service

from factories import make_workspace

SPEC_A = {"nodes": [{"id": "n1", "type": "read"}], "connections": []}
SPEC_B = {"nodes": [{"id": "n1", "type": "read"}, {"id": "n2", "type": "write"}], "connections": []}


def _save(db, workspace, spec, base_version, name=None):
    return service.update_workspace(
        db, workspace=workspace, name=name, spec=spec, base_version=base_version, locks={}, actor_id=uuid.uuid4()
    )


@pytest.mark.test_id("WB-333")
def test_saving_a_spec_stores_it_and_increments_the_version(db):
    ws = make_workspace(db)
    before = ws.spec_version

    saved = _save(db, ws, SPEC_A, before)

    assert saved.spec == SPEC_A
    assert saved.spec_version == before + 1


@pytest.mark.test_id("WB-334")
def test_each_successful_save_increments_the_version_by_one(db):
    ws = make_workspace(db)
    version = ws.spec_version

    for spec in (SPEC_A, SPEC_B, SPEC_A):
        version = _save(db, ws, spec, version).spec_version

    assert version == ws.spec_version


@pytest.mark.test_id("WB-335")
def test_save_based_on_a_stale_version_is_rejected(db):
    ws = make_workspace(db)
    stale = ws.spec_version
    _save(db, ws, SPEC_A, stale)

    with pytest.raises(SpecConflictError):
        _save(db, ws, SPEC_B, stale)


@pytest.mark.test_id("WB-336")
def test_rejected_save_leaves_the_newer_spec_untouched(db):
    ws = make_workspace(db)
    stale = ws.spec_version
    newest = _save(db, ws, SPEC_A, stale).spec_version

    with pytest.raises(SpecConflictError):
        _save(db, ws, SPEC_B, stale)

    db.refresh(ws)
    assert ws.spec == SPEC_A
    assert ws.spec_version == newest


@pytest.mark.test_id("WB-337")
def test_conflict_returns_the_latest_version_and_spec_for_reloading(db):
    ws = make_workspace(db)
    stale = ws.spec_version
    newest = _save(db, ws, SPEC_A, stale).spec_version

    with pytest.raises(SpecConflictError) as exc:
        _save(db, ws, SPEC_B, stale)

    assert exc.value.status_code == 409
    assert exc.value.code == "spec_version_conflict"
    assert exc.value.extra["version"] == newest
    assert exc.value.extra["spec"] == SPEC_A


@pytest.mark.test_id("WB-338")
def test_save_from_a_version_in_the_future_is_also_rejected(db):
    ws = make_workspace(db)

    with pytest.raises(SpecConflictError):
        _save(db, ws, SPEC_A, ws.spec_version + 5)


@pytest.mark.test_id("WB-339")
def test_spec_save_requires_a_base_version(db):
    ws = make_workspace(db)

    with pytest.raises(AppError, match="base_version"):
        _save(db, ws, SPEC_A, None)


@pytest.mark.test_id("WB-340")
def test_rename_alone_does_not_change_the_spec_version(db):
    ws = make_workspace(db)
    before = ws.spec_version

    renamed = service.update_workspace(
        db, workspace=ws, name="Renamed", spec=None, base_version=None, locks={}, actor_id=uuid.uuid4()
    )

    assert renamed.name == "Renamed"
    assert renamed.spec_version == before
