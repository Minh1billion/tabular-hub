"""WB-03 - request_cancel_run (app/run/service.py). V(G) = 5, 5 basis paths."""
import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.core.exceptions import ConflictError
from app.run import service


def make_db(updated_rows):
    db = MagicMock()
    db.query.return_value.filter.return_value.update.return_value = updated_rows
    return db


def update_values(db):
    return db.query.return_value.filter.return_value.update.call_args[0][0]


def make_run(status):
    return SimpleNamespace(id=uuid.uuid4(), status=status)


# P1: dang cancelling -> tra ve ngay (idempotent)
def test_wb_tc_19_already_cancelling_is_idempotent():
    db = make_db(1)
    run = make_run("cancelling")
    assert service.request_cancel_run(db, run=run) is run
    db.commit.assert_not_called()
    db.query.assert_not_called()


# P2: run dang queued -> cancelled
def test_wb_tc_20_cancel_queued_run():
    db = make_db(1)
    run = make_run("queued")
    assert service.request_cancel_run(db, run=run) is run
    values = update_values(db)
    assert values["status"] == "cancelled"
    assert "cancelled_at" in values
    db.commit.assert_called_once()
    db.refresh.assert_called_once_with(run)


# P3: run dang running -> cancelling
def test_wb_tc_21_cancel_running_run():
    db = make_db(1)
    run = make_run("running")
    assert service.request_cancel_run(db, run=run) is run
    assert update_values(db) == {"status": "cancelling"}
    db.commit.assert_called_once()


# P4: trang thai khac (da ket thuc / pending_upload) -> ConflictError
@pytest.mark.parametrize("status", ["completed", "failed", "cancelled", "pending_upload"])
def test_wb_tc_22_cancel_in_other_status_conflicts(status):
    db = make_db(1)
    run = make_run(status)
    with pytest.raises(ConflictError) as exc:
        service.request_cancel_run(db, run=run)
    assert status in exc.value.detail
    db.commit.assert_not_called()


# P5: queued nhung bi worker doi trang thai truoc (updated == 0) -> ConflictError
def test_wb_tc_23_race_condition_on_queued_run():
    db = make_db(0)
    run = make_run("queued")
    with pytest.raises(ConflictError):
        service.request_cancel_run(db, run=run)
    db.commit.assert_called_once()


# Bo sung: race condition o nhanh running
def test_wb_tc_24_race_condition_on_running_run():
    db = make_db(0)
    run = make_run("running")
    with pytest.raises(ConflictError):
        service.request_cancel_run(db, run=run)
