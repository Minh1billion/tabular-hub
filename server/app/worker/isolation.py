import importlib
import logging
import multiprocessing
import os
import signal
import time
from contextlib import nullcontext
from datetime import datetime, timezone
from typing import Any, Callable, Iterator

from app.core.config import settings
from app.shared.units import format_bytes

logger = logging.getLogger("app.worker.isolation")

# Import path of the function the child runs; tests can inject another.
DEFAULT_EXECUTOR = "app.worker.execution:execute_events"

# Key marking internal pipe messages (done/error) as opposed to engine events.
_CONTROL = "__control__"
# Events after which the child has nothing more to report.
_TERMINAL = ("completed", "failed", "cancelled")

def _event(name: str, **data: Any) -> dict[str, Any]:
    """Build an event in the engine's format.

    Args:
        name (str): Event name (`failed`, `cancelled`...).
        **data (Any): Extra fields merged into the event.
    Returns:
        dict[str, Any]: `{"event", "ts", **data}` with an ISO-8601 UTC timestamp.
    """
    return {"event": name, "ts": datetime.now(timezone.utc).isoformat(), **data}

def _resolve(path: str) -> Callable[..., Iterator[dict[str, Any]]]:
    """Import a callable from a `module:attr` path.

    Args:
        path (str): e.g. `app.worker.execution:execute_events`.
    Returns:
        Callable[..., Iterator[dict]]: The executor function.
    """
    module, _, attr = path.partition(":")
    return getattr(importlib.import_module(module), attr)

def anon_rss_bytes(pid: int) -> int | None:
    """Measure the memory a process has actually allocated.

    Args:
        pid (int): Process id.
    Returns:
        int | None: Anonymous resident memory in bytes; None if it cannot be read (process gone, non-Linux).
    """
    try:
        # RssAnon counts anonymous memory only (heap), not file-backed pages that can be reclaimed.
        with open(f"/proc/{pid}/status") as handle:
            for line in handle:
                if line.startswith("RssAnon:"):
                    return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    try:
        # Fallback for kernels without RssAnon: total RSS, which also counts file-backed pages.
        with open(f"/proc/{pid}/statm") as handle:
            return int(handle.read().split()[1]) * os.sysconf("SC_PAGE_SIZE")
    except (OSError, ValueError, IndexError):
        return None

# Above limit x 1.25 the run is killed immediately; smaller overshoots must persist for several polls.
MEMORY_HARD_FACTOR = 1.25

def memory_breach(used: int | None, limit: int, strikes: int, required: int) -> tuple[bool, int]:
    """Decide whether a run exceeded its memory limit.

    Args:
        used (int | None): Current usage in bytes; None (unreadable) counts as within the limit.
        limit (int): Allowed bytes.
        strikes (int): Consecutive over-limit polls so far.
        required (int): Consecutive polls over the limit that trigger a kill.
    Returns:
        tuple[bool, int]: `(breached, new_strikes)`; breached at once above limit x 1.25, otherwise after `required` strikes.
    """
    if used is None or used <= limit:
        return False, 0
    strikes += 1
    return used > limit * MEMORY_HARD_FACTOR or strikes >= max(required, 1), strikes

def memory_limit_message(limit_bytes: int) -> str:
    """Build the user-facing error for a memory kill.

    Args:
        limit_bytes (int): The limit that was exceeded.
    Returns:
        str: Message naming the limit and how to fix it (mentions the plan only when billing is enabled).
    """
    if not settings.BILLING_ENABLED:
        return (
            f"Run used more than {format_bytes(limit_bytes)} of memory, the limit of this server, and was stopped. "
            "Filter rows or drop columns earlier in the pipeline."
        )
    return (
        f"Run used more than {format_bytes(limit_bytes)} of memory, the limit on your plan, and was stopped. "
        "Filter rows or drop columns earlier in the pipeline, or upgrade your plan."
    )

# Message Polars fails with when a run spills more than its disk budget.
SPILL_DISK_MARKER = "out-of-core disk budget"

def spill_limit_message(limit_bytes: int | None) -> str:
    """Build the user-facing error for a run that spilled too much data to disk.

    Args:
        limit_bytes (int | None): The disk limit that was exceeded.
    Returns:
        str: Message naming the limit and how to fix it (mentions the plan only when billing is enabled).
    """
    amount = f"{format_bytes(limit_bytes)} " if limit_bytes else ""
    if not settings.BILLING_ENABLED:
        return (
            f"Run spilled more than {amount}to disk, the limit of this server, and was stopped. "
            "Filter rows or drop columns earlier in the pipeline."
        )
    return (
        f"Run spilled more than {amount}to disk, the limit on your plan, and was stopped. "
        "Filter rows or drop columns earlier in the pipeline, or upgrade your plan."
    )

def _as_spill_failure(event: dict[str, Any], limit_bytes: int | None) -> dict[str, Any]:
    """Replace Polars' disk budget error with the user-facing spill limit failure.

    Args:
        event (dict[str, Any]): Event from the child.
        limit_bytes (int | None): The disk limit of the run.
    Returns:
        dict[str, Any]: A `SpillLimitExceeded` failure if the event is a failure caused by the disk budget; otherwise the
        event unchanged.
    """
    if event.get("event") == "failed" and SPILL_DISK_MARKER in str(event.get("error", "")):
        return {**event, "error": spill_limit_message(limit_bytes), "error_type": "SpillLimitExceeded"}
    return event

def _on_sigterm(signum, frame):
    # 143 = 128 + SIGTERM. Exiting via SystemExit lets finally-blocks and cleanup run.
    """SIGTERM handler for the run process: exit via SystemExit so cleanup code runs.

    Args:
        signum (int): Signal number.
        frame (FrameType): Current frame (unused).
    """
    raise SystemExit(143)

class _CommitGate:
    """State shared with the run process.

    Lets the engine ask permission before committing outputs, and lets the parent defer killing it mid-commit.
    """
    def __init__(self, ctx, cancel_event) -> None:
        """Args:
            ctx (multiprocessing context): Context used to create the shared lock and flags.
            cancel_event (multiprocessing.Event): Set by the parent when cancellation is requested.
        """
        self.cancel_event = cancel_event
        self._lock = ctx.Lock()
        self._committing = ctx.Value("b", 0, lock=False)
        self._stopping = ctx.Value("b", 0, lock=False)

    def __call__(self, revocable: bool) -> bool:
        """Called by the engine before it publishes outputs.

        Args:
            revocable (bool): True if the step can still be cancelled; then a pending cancel denies it.
        Returns:
            bool: True to proceed (and mark the run as committing); False if the run is being stopped or cancelled.
        """
        with self._lock:
            if self._stopping.value or (revocable and self.cancel_event.is_set()):
                return False
            self._committing.value = 1
            return True

    @property
    def committing(self) -> bool:
        """Whether the engine has started committing outputs.

        Returns:
            bool: True once permission was granted.
        """
        return bool(self._committing.value)

    def terminate(self, proc, *, force: bool = False) -> bool:
        """Stop the run process, unless it is mid-commit.

        Args:
            proc (multiprocessing.Process): Run process.
            force (bool): Stop even while committing (used after the commit grace expires).
        Returns:
            bool: True if the process was signalled; False if the stop was deferred because of a commit.
        """
        with self._lock:
            if self._committing.value and not force:
                return False
            self._stopping.value = 1
            if proc.is_alive():
                proc.terminate()
            return True

def _child_main(conn, gate: _CommitGate, payload: dict[str, Any]) -> None:
    """Entry point of the run process: execute the work and stream events back to the parent.

    Args:
        conn (Connection): Pipe end used to send events and a final `done`/`error` control message.
        gate (_CommitGate): Shared commit gate and cancel event.
        payload (dict[str, Any]): `executor`, `kind`, `spec`, `bucket`, `run_id`.
    """
    signal.signal(signal.SIGTERM, _on_sigterm)
    try:
        # Only the built-in executor uses the engine; custom executors (tests) are left alone.
        if payload["executor"] == DEFAULT_EXECUTOR:
            from app.core.engine import scope_to_run

            scope_to_run(payload["run_id"])
        executor = _resolve(payload["executor"])
        events = executor(
            kind=payload["kind"],
            spec=payload["spec"],
            bucket=payload["bucket"],
            cancel_check=gate.cancel_event.is_set,
            commit_gate=gate,
        )
        for event in events:
            conn.send(event)
        conn.send({_CONTROL: "done"})
    except Exception as exc:
        try:
            conn.send({_CONTROL: "error", "error": str(exc) or type(exc).__name__, "error_type": type(exc).__name__})
        except Exception:
            pass
    finally:
        conn.close()

def _wait_stopped(proc, term_grace: float) -> None:
    """Wait for a process to exit, killing it if it does not.

    Args:
        proc (multiprocessing.Process): Process that was asked to stop.
        term_grace (float): Seconds to wait before SIGKILL.
    """
    proc.join(term_grace)
    if proc.is_alive():
        proc.kill()
        proc.join(5)

def _purge_run_journal(run_id: str) -> None:
    """Delete a run's temporary files, logging (not raising) on failure.

    Args:
        run_id (str): Run id.
    """
    from app.core.engine import purge_run_journal

    try:
        purge_run_journal(run_id)
    except Exception:
        logger.warning("failed to purge temporary files of run %s", run_id, exc_info=True)

def _purge_run_spill(run_id: str) -> None:
    """Delete a run's spill files, logging (not raising) on failure.

    Args:
        run_id (str): Run id.
    """
    from app.core.engine import purge_run_spill

    try:
        purge_run_spill(run_id)
    except Exception:
        logger.warning("failed to purge spill files of run %s", run_id, exc_info=True)

def run_in_subprocess(
    *,
    run_id: str,
    kind: str,
    spec: dict[str, Any],
    bucket: str,
    max_seconds: float | None = None,
    cancel_grace: float | None = None,
    term_grace: float = 5.0,
    poll_interval: float = 0.5,
    cancel_requested: Callable[[], bool] | None = None,
    executor: str = DEFAULT_EXECUTOR,
    memory_limit_bytes: int | None = None,
    memory_budget_bytes: int | None = None,
    spill_limit_bytes: int | None = None,
) -> Iterator[dict[str, Any]]:
    """Execute a run in a separate process and stream its events, enforcing time, memory and cancellation.

    Args:
        run_id (str): Run id (names the process and its temp-file journal).
        kind (str): `pipeline`, `import` or `export`.
        spec (dict[str, Any]): Run spec.
        bucket (str): Workspace id.
        max_seconds (float | None): Wall-clock limit; defaults to `RUN_MAX_SECONDS`.
        cancel_grace (float | None): Seconds a cancelled run may keep going before it is killed;
        defaults to `RUN_CANCEL_GRACE_SECONDS`.
        term_grace (float): Seconds between SIGTERM and SIGKILL when stopping.
        poll_interval (float): Seconds between cancel/time checks.
        cancel_requested (Callable[[], bool] | None): Cancel probe; defaults to the Redis cancel flag.
        executor (str): `module:function` the child runs; defaults to the engine executor.
        memory_limit_bytes (int | None): Anonymous-memory cap; None or 0 disables the check.
        memory_budget_bytes (int | None): Memory at which Polars starts spilling to disk; None leaves Polars alone.
        spill_limit_bytes (int | None): Most the run may spill to disk; None leaves Polars alone.
    Yields:
        dict[str, Any]: Events from the child, plus synthesized terminal events when the run is stopped or dies:
        `failed` (MemoryLimitExceeded, SpillLimitExceeded, RunTimeout, ProcessCrashed) or a forced `cancelled`.
    """
    from app.core.config import settings

    if cancel_requested is None:
        from app.core.queue import is_cancel_requested

        def cancel_requested() -> bool:
            return is_cancel_requested(run_id)

    max_seconds = settings.RUN_MAX_SECONDS if max_seconds is None else max_seconds
    cancel_grace = settings.RUN_CANCEL_GRACE_SECONDS if cancel_grace is None else cancel_grace

    # 'spawn' starts a fresh interpreter, so the child inherits no DB/Redis connections or threads from the worker.
    ctx = multiprocessing.get_context("spawn")
    parent_conn, child_conn = ctx.Pipe(duplex=False)
    cancel_event = ctx.Event()
    gate = _CommitGate(ctx, cancel_event)
    proc = ctx.Process(
        target=_child_main,
        args=(
            child_conn,
            gate,
            {"executor": executor, "kind": kind, "spec": spec, "bucket": bucket, "run_id": run_id},
        ),
        name=f"run-{run_id}",
        daemon=True,
    )
    spill = None
    if memory_budget_bytes or spill_limit_bytes:
        from app.core.engine import run_spill_config

        spill = run_spill_config(run_id, memory_budget_bytes=memory_budget_bytes, disk_budget_bytes=spill_limit_bytes)
    try:
        # Polars reads its spill settings when the child imports it, so they must be set before the child starts.
        with spill.applied() if spill is not None else nullcontext():
            proc.start()
    except BaseException:
        if spill is not None:
            _purge_run_spill(run_id)
        raise
    # Close the parent's copy of the child's pipe end so EOF is seen when the child exits.
    child_conn.close()

    started = time.monotonic()
    deadline = started + max_seconds
    cancel_deadline: float | None = None
    last_check = started
    last_memory_check = started
    memory_strikes = 0
    # Poll faster while a memory limit is being enforced.
    wait = min(poll_interval, settings.RUN_MEMORY_POLL_SECONDS) if memory_limit_bytes else poll_interval
    terminal_seen = False
    finished = False
    commit_seen: float | None = None
    deferred_logged = False

    def stop(now: float) -> bool:
        """Try to stop the child now.

        Args:
            now (float): Current monotonic time.
        Returns:
            bool: True if it was stopped; False if deferred because it is committing outputs (until the commit grace expires).
        """
        nonlocal commit_seen, deferred_logged
        expired = False
        # Outputs are being committed: killing now could leave half-published datasets, so wait up to
        # RUN_COMMIT_GRACE_SECONDS.
        if gate.committing:
            if commit_seen is None:
                commit_seen = now
            expired = now - commit_seen >= settings.RUN_COMMIT_GRACE_SECONDS
        if not gate.terminate(proc, force=expired):
            if not deferred_logged:
                deferred_logged = True
                logger.info("run %s is committing its outputs, stopping it once they are published", run_id)
            return False
        _wait_stopped(proc, term_grace)
        return True

    try:
        while True:
            now = time.monotonic()
            if memory_limit_bytes and now - last_memory_check >= wait:
                last_memory_check = now
                # Sampled by the parent process on its own poll timer.
                used = anon_rss_bytes(proc.pid)
                exceeded, memory_strikes = memory_breach(used, memory_limit_bytes, memory_strikes, settings.RUN_MEMORY_BREACH_POLLS)
                if exceeded:
                    logger.warning("run %s used %s of memory (limit %s), killing it", run_id, format_bytes(used), format_bytes(memory_limit_bytes))
                    gate.terminate(proc, force=True)
                    _wait_stopped(proc, term_grace)
                    yield _event("failed", error=memory_limit_message(memory_limit_bytes), error_type="MemoryLimitExceeded")
                    return
            if now - last_check >= poll_interval:
                last_check = now
                if cancel_deadline is None:
                    try:
                        requested = cancel_requested()
                    except Exception:
                        logger.warning("cancel check failed for run %s", run_id, exc_info=True)
                        requested = False
                    if requested:
                        cancel_event.set()
                        cancel_deadline = now + cancel_grace
                if cancel_deadline is not None and now >= cancel_deadline and stop(now):
                    logger.warning("run %s ignored cancellation for %ss, killing it", run_id, cancel_grace)
                    yield _event("cancelled", data={"execution_id": None, "processed": None, "total": None, "forced": True})
                    return
                if now >= deadline and stop(now):
                    logger.warning("run %s exceeded %ss, killing it", run_id, max_seconds)
                    yield _event(
                        "failed",
                        error=f"Run exceeded the {max_seconds:g}s time limit and was stopped",
                        error_type="RunTimeout",
                    )
                    return

            # Wait up to `wait` seconds for the next event; this is also the loop's sleep.
            if parent_conn.poll(wait):
                try:
                    message = parent_conn.recv()
                except EOFError:
                    break
                if isinstance(message, dict) and _CONTROL in message:
                    if message[_CONTROL] == "done":
                        finished = True
                        break
                    yield _as_spill_failure(
                        _event("failed", error=message["error"], error_type=message["error_type"]), spill_limit_bytes
                    )
                    return
                message = _as_spill_failure(message, spill_limit_bytes)
                yield message
                if message.get("event") in _TERMINAL:
                    terminal_seen = True
                    finished = True
                    break
            # The child exited without a final message and nothing is left to read.
            elif not proc.is_alive() and not parent_conn.poll(0):
                break

        proc.join(term_grace)
        code = proc.exitcode
        if not terminal_seen and code not in (0, None):
            # Exit code -9 is SIGKILL, in practice almost always the kernel OOM killer.
            hint = " (killed, probably out of memory)" if code == -9 else ""
            yield _event(
                "failed",
                error=f"Run process exited unexpectedly with code {code}{hint}",
                error_type="ProcessCrashed",
            )
    finally:
        # If the consumer stopped early while the child is committing, let the commit finish instead of leaving half-
        # written outputs.
        if not finished and gate.committing and proc.is_alive():
            proc.join(settings.RUN_COMMIT_GRACE_SECONDS)
        gate.terminate(proc, force=True)
        _wait_stopped(proc, term_grace)
        parent_conn.close()
        if executor == DEFAULT_EXECUTOR:
            _purge_run_journal(run_id)
        if spill is not None:
            _purge_run_spill(run_id)
