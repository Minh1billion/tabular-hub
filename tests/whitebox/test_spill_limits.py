import os
import time
from pathlib import Path

import pytest

from app.modules.billing import plans, service
from app.core.config import settings
from app.worker import isolation

MB = 1024 * 1024


@pytest.fixture(autouse=True)
def spill_settings(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "RUN_SPILL_MEMORY_FRACTION", 0.5)
    monkeypatch.setattr(settings, "RUN_SPILL_CEILING_MB", 0)
    monkeypatch.setattr(settings, "ENGINE_STORAGE_ROOT", str(tmp_path / "tm"))


# ---- plan limits ---------------------------------------------------------------------------------


@pytest.mark.test_id("WB-178")
def test_every_plan_has_a_spill_limit_that_grows_with_the_tier():
    limits = [plans.PLAN_LIMITS[tier]["max_run_spill_bytes"] for tier in plans.TIER_ORDER]
    assert all(limit > 0 for limit in limits)
    assert limits == sorted(limits)


@pytest.mark.test_id("WB-179")
def test_machine_limits_use_the_disk_for_spilling():
    assert plans.machine_limits()["max_run_spill_bytes"] > 0


@pytest.mark.test_id("WB-180")
def test_memory_budget_is_a_fraction_of_the_memory_limit(monkeypatch):
    assert plans.run_memory_budget_bytes(2048 * MB) == 1024 * MB
    monkeypatch.setattr(settings, "RUN_SPILL_MEMORY_FRACTION", 0.25)
    assert plans.run_memory_budget_bytes(2048 * MB) == 512 * MB


@pytest.mark.test_id("WB-181")
def test_budget_is_never_zero(monkeypatch):
    monkeypatch.setattr(settings, "RUN_SPILL_MEMORY_FRACTION", 0.0)
    assert plans.run_memory_budget_bytes(1) == 1


@pytest.mark.test_id("WB-182")
def test_spill_ceiling_caps_the_plan_limit(monkeypatch):
    limits = {"max_run_spill_bytes": 10 * 1024 * MB}
    assert plans.run_spill_limit_bytes(limits) == 10 * 1024 * MB
    monkeypatch.setattr(settings, "RUN_SPILL_CEILING_MB", 512)
    assert plans.run_spill_limit_bytes(limits) == 512 * MB
    monkeypatch.setattr(settings, "RUN_SPILL_CEILING_MB", 99999)
    assert plans.run_spill_limit_bytes(limits) == 10 * 1024 * MB


@pytest.mark.test_id("WB-183")
def test_public_limits_expose_the_spill_limit_with_its_ceiling(monkeypatch):
    monkeypatch.setattr(settings, "RUN_SPILL_CEILING_MB", 512)
    assert service.public_limits(plans.PLAN_LIMITS["team"])["max_run_spill_bytes"] == 512 * MB


# ---- failure message -----------------------------------------------------------------------------


@pytest.mark.test_id("WB-184")
@pytest.mark.parametrize("billing", [True, False])
def test_disk_budget_failure_becomes_a_spill_limit_failure(monkeypatch, billing):
    monkeypatch.setattr(settings, "BILLING_ENABLED", billing)
    event = {"event": "failed", "error": "Node 'o' failed: query aborted: spilled data exceeded the out-of-core disk budget", "error_type": "NodeExecutionError"}

    result = isolation._as_spill_failure(event, 2048 * MB)

    assert result["error_type"] == "SpillLimitExceeded"
    assert "2.0 GB" in result["error"]
    assert ("upgrade your plan" in result["error"]) is billing


@pytest.mark.test_id("WB-185")
def test_other_failures_and_events_are_left_alone():
    failed = {"event": "failed", "error": "boom", "error_type": "ValueError"}
    done = {"event": "completed"}
    assert isolation._as_spill_failure(failed, 1) == failed
    assert isolation._as_spill_failure(done, 1) == done


# ---- real subprocess -----------------------------------------------------------------------------


def report_environment(*, kind, spec, bucket, cancel_check, commit_gate=None):
    directory = Path(os.environ["POLARS_OOC_SPILL_DIR"])
    (directory / "marker.spill").write_text("x")
    yield {
        "event": "completed",
        "ts": "2026-01-01T00:00:00+00:00",
        "memory_mb": os.environ.get("POLARS_OOC_MEMORY_BUDGET_MB"),
        "disk_mb": os.environ.get("POLARS_OOC_DISK_BUDGET_MB"),
        "directory": str(directory),
        "existed": directory.is_dir(),
    }


def sort_with_tiny_disk(*, kind, spec, bucket, cancel_check, commit_gate=None):
    import polars as pl

    source = Path(spec["dir"]) / "in.parquet"
    i = pl.int_range(0, 3_000_000, eager=True)
    pl.DataFrame({"x": i.hash(1)}).write_parquet(source, row_group_size=100_000)
    pl.scan_parquet(source).sort("x").sink_parquet(Path(spec["dir"]) / "out.parquet")
    yield {"event": "completed", "ts": "2026-01-01T00:00:00+00:00"}


def run(executor, spec=None, **kwargs):
    return list(
        isolation.run_in_subprocess(
            run_id="spill-run",
            kind="pipeline",
            spec=spec or {},
            bucket="b",
            max_seconds=120,
            cancel_requested=lambda: False,
            executor=f"test_spill_limits:{executor}",
            **kwargs,
        )
    )


@pytest.mark.test_id("WB-186")
def test_child_gets_the_budgets_and_its_own_spill_folder_and_it_is_removed_afterwards(tmp_path):
    events = run("report_environment", memory_budget_bytes=512 * MB, spill_limit_bytes=2048 * MB)

    assert events[-1]["memory_mb"] == "512"
    assert events[-1]["disk_mb"] == "2048"
    assert events[-1]["existed"] is True
    assert events[-1]["directory"] == str((tmp_path / "tm" / ".spill").resolve() / "spill-run")
    assert not Path(events[-1]["directory"]).exists()


@pytest.mark.test_id("WB-187")
def test_parent_environment_is_not_changed_by_a_run():
    before = {key: os.environ.get(key) for key in ("POLARS_OOC_MEMORY_BUDGET_MB", "POLARS_OOC_SPILL_DIR")}

    run("report_environment", memory_budget_bytes=512 * MB, spill_limit_bytes=2048 * MB)

    assert {key: os.environ.get(key) for key in before} == before


def report_environment_unset(*, kind, spec, bucket, cancel_check, commit_gate=None):
    yield {"event": "completed", "ts": "2026-01-01T00:00:00+00:00", "dir": os.environ["POLARS_OOC_SPILL_DIR"]}


@pytest.mark.test_id("WB-188")
def test_without_budgets_the_child_gets_no_spill_settings_and_no_folder_is_made():
    events = run("report_environment_unset")
    # The executor reads POLARS_OOC_SPILL_DIR, which is not set, so the run fails.
    assert events[-1]["event"] == "failed"
    assert events[-1]["error_type"] == "KeyError"
    assert not Path(settings.ENGINE_STORAGE_ROOT, ".spill").exists()


@pytest.mark.test_id("WB-189")
def test_a_run_over_its_disk_limit_fails_with_the_spill_message(tmp_path):
    started = time.monotonic()

    events = run("sort_with_tiny_disk", {"dir": str(tmp_path)}, memory_budget_bytes=8 * MB, spill_limit_bytes=1 * MB)

    assert time.monotonic() - started < 100
    assert events[-1]["event"] == "failed"
    assert events[-1]["error_type"] == "SpillLimitExceeded"
    assert "to disk" in events[-1]["error"]
    assert not (tmp_path / "tm" / ".spill" / "spill-run").exists()
