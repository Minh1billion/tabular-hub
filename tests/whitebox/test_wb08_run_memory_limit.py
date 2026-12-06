import os
import time

import pytest

from app.worker import isolation

pytestmark = pytest.mark.skipif(not os.path.exists("/proc/self/status"), reason="needs Linux /proc")

MB = 1024 * 1024


def hog(*, kind, spec, bucket, cancel_check):
    block = b"x" * (300 * MB)
    time.sleep(30)
    yield {"event": "completed", "ts": "2026-01-01T00:00:00+00:00", "size": len(block)}


def light(*, kind, spec, bucket, cancel_check):
    yield {"event": "completed", "ts": "2026-01-01T00:00:00+00:00"}


def run(executor, memory_limit_bytes):
    return list(
        isolation.run_in_subprocess(
            run_id="wb08",
            kind="pipeline",
            spec={},
            bucket="b",
            max_seconds=60,
            cancel_requested=lambda: False,
            executor=f"test_wb08_run_memory_limit:{executor}",
            memory_limit_bytes=memory_limit_bytes,
        )
    )


def test_wb_tc_36_anon_rss_reads_own_process():
    used = isolation.anon_rss_bytes(os.getpid())
    assert used is not None and used > 0


def test_wb_tc_37_anon_rss_unknown_pid_is_none():
    assert isolation.anon_rss_bytes(2**22 + 12345) is None


def test_wb_tc_38_run_over_memory_limit_is_killed():
    started = time.monotonic()
    events = run("hog", 150 * MB)
    assert time.monotonic() - started < 20
    assert [e["event"] for e in events] == ["failed"]
    assert events[0]["error_type"] == "MemoryLimitExceeded"
    assert "150.0 MB" in events[0]["error"]


def test_wb_tc_39_run_under_memory_limit_completes():
    events = run("light", 150 * MB)
    assert [e["event"] for e in events] == ["completed"]


def test_wb_tc_40_no_memory_limit_means_no_check():
    events = run("light", None)
    assert [e["event"] for e in events] == ["completed"]
