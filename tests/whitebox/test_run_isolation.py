import time
from datetime import datetime, timezone
from pathlib import Path

import pytest

from app.core import engine as engine_module
from app.core.config import settings
from app.worker import isolation

pytestmark = pytest.mark.skipif(not hasattr(isolation.multiprocessing, "get_context"), reason="needs multiprocessing")


def _event(name, **data):
    return {"event": name, "ts": datetime.now(timezone.utc).isoformat(), **data}


def waits_for_cancel_then_commits(*, kind, spec, bucket, cancel_check, commit_gate):
    while not cancel_check():
        time.sleep(0.05)
    if not commit_gate(True):
        yield _event("cancelled", data={"execution_id": None, "processed": 0, "total": 1})
        return
    yield _event("completed", data={})


def slow_commit(*, kind, spec, bucket, cancel_check, commit_gate):
    assert commit_gate(True)
    Path(spec["marker"]).touch()
    time.sleep(spec["seconds"])
    yield _event("completed", data={})


def ignores_cancel(*, kind, spec, bucket, cancel_check, commit_gate):
    time.sleep(60)
    yield _event("completed", data={})


def run(executor, spec=None, **kwargs):
    options = {"run_id": "run-1", "kind": "pipeline", "spec": spec or {}, "bucket": "b", "poll_interval": 0.1, "term_grace": 2.0}
    options.update(kwargs)
    return list(isolation.run_in_subprocess(executor=f"test_run_isolation:{executor}", **options))


def terminal(events):
    return events[-1]


@pytest.mark.test_id("WB-138")
def test_cancel_before_commit_is_vetoed_without_killing():
    events = run("waits_for_cancel_then_commits", cancel_requested=lambda: True, cancel_grace=30, max_seconds=60)
    assert terminal(events)["event"] == "cancelled"
    assert "forced" not in terminal(events)["data"]


@pytest.mark.test_id("WB-139")
def test_cancel_during_commit_waits_for_the_commit(tmp_path):
    marker = tmp_path / "committing"
    events = run(
        "slow_commit",
        {"marker": str(marker), "seconds": 2.0},
        cancel_requested=marker.exists,
        cancel_grace=0.3,
        max_seconds=60,
    )
    assert terminal(events)["event"] == "completed"


@pytest.mark.test_id("WB-140")
def test_timeout_during_commit_waits_for_the_commit(tmp_path):
    marker = tmp_path / "committing"
    events = run("slow_commit", {"marker": str(marker), "seconds": 4.0}, cancel_requested=lambda: False, max_seconds=2.5)
    assert terminal(events)["event"] == "completed"


@pytest.mark.test_id("WB-141")
def test_commit_that_outlives_the_commit_grace_is_stopped(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "RUN_COMMIT_GRACE_SECONDS", 1.0)
    marker = tmp_path / "committing"
    started = time.monotonic()
    events = run(
        "slow_commit",
        {"marker": str(marker), "seconds": 60},
        cancel_requested=marker.exists,
        cancel_grace=0.2,
        max_seconds=60,
    )
    assert terminal(events)["event"] == "cancelled"
    assert terminal(events)["data"]["forced"] is True
    assert time.monotonic() - started < 30


@pytest.mark.test_id("WB-142")
def test_cancel_outside_commit_still_forces_the_stop():
    started = time.monotonic()
    events = run("ignores_cancel", cancel_requested=lambda: True, cancel_grace=0.5, max_seconds=60)
    assert terminal(events)["data"]["forced"] is True
    assert time.monotonic() - started < 30


@pytest.mark.test_id("WB-143")
def test_timeout_outside_commit_fails_the_run():
    events = run("ignores_cancel", cancel_requested=lambda: False, max_seconds=1.0)
    assert terminal(events)["event"] == "failed"
    assert terminal(events)["error_type"] == "RunTimeout"


@pytest.mark.test_id("WB-144")
def test_run_scoped_engine_has_no_cleaner_and_its_own_journal(monkeypatch):
    monkeypatch.setattr(engine_module, "engine_lifecycle", engine_module.engine_lifecycle)
    engine_module.scope_to_run("run-xyz")
    scoped = engine_module.engine_lifecycle._settings
    assert scoped.cleanup_interval is None
    assert scoped.journal_scope == "run-xyz"


@pytest.mark.test_id("WB-145")
def test_purge_run_journal_removes_recorded_temporary_files(tmp_path, monkeypatch):
    from tabular_manner.engine.infrastructure.tmp_journal import TmpJournal

    monkeypatch.setattr(settings, "ENGINE_STORAGE_ROOT", str(tmp_path))
    leftover = tmp_path / "out.csv.tmp-0123456789abcdef0123456789abcdef"
    leftover.write_text("partial")
    TmpJournal(tmp_path / ".journal" / "run-1").record(leftover)
    other = tmp_path / "keep.csv.tmp-fedcba9876543210fedcba9876543210"
    other.write_text("other run")
    TmpJournal(tmp_path / ".journal" / "run-2").record(other)

    engine_module.purge_run_journal("run-1")

    assert not leftover.exists()
    assert not (tmp_path / ".journal" / "run-1").exists()
    assert other.exists()
