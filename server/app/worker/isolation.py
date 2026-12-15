import importlib
import logging
import multiprocessing
import os
import signal
import time
from datetime import datetime, timezone
from typing import Any, Callable, Iterator

from app.core.config import settings
from app.shared.units import format_bytes

logger = logging.getLogger("app.worker.isolation")

DEFAULT_EXECUTOR = "app.worker.execution:execute_events"

_CONTROL = "__control__"
_TERMINAL = ("completed", "failed", "cancelled")

def _event(name: str, **data: Any) -> dict[str, Any]:
    return {"event": name, "ts": datetime.now(timezone.utc).isoformat(), **data}

def _resolve(path: str) -> Callable[..., Iterator[dict[str, Any]]]:
    module, _, attr = path.partition(":")
    return getattr(importlib.import_module(module), attr)

def anon_rss_bytes(pid: int) -> int | None:
    try:
        with open(f"/proc/{pid}/status") as handle:
            for line in handle:
                if line.startswith("RssAnon:"):
                    return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    try:
        with open(f"/proc/{pid}/statm") as handle:
            return int(handle.read().split()[1]) * os.sysconf("SC_PAGE_SIZE")
    except (OSError, ValueError, IndexError):
        return None

MEMORY_HARD_FACTOR = 1.25

def memory_breach(used: int | None, limit: int, strikes: int, required: int) -> tuple[bool, int]:
    if used is None or used <= limit:
        return False, 0
    strikes += 1
    return used > limit * MEMORY_HARD_FACTOR or strikes >= max(required, 1), strikes

def memory_limit_message(limit_bytes: int) -> str:
    if not settings.BILLING_ENABLED:
        return (
            f"Run used more than {format_bytes(limit_bytes)} of memory, the limit of this server, and was stopped. "
            "Filter rows or drop columns earlier in the pipeline."
        )
    return (
        f"Run used more than {format_bytes(limit_bytes)} of memory, the limit on your plan, and was stopped. "
        "Filter rows or drop columns earlier in the pipeline, or upgrade your plan."
    )

def _on_sigterm(signum, frame):
    raise SystemExit(143)

class _CommitGate:
    def __init__(self, ctx, cancel_event) -> None:
        self.cancel_event = cancel_event
        self._lock = ctx.Lock()
        self._committing = ctx.Value("b", 0, lock=False)
        self._stopping = ctx.Value("b", 0, lock=False)

    def __call__(self, revocable: bool) -> bool:
        with self._lock:
            if self._stopping.value or (revocable and self.cancel_event.is_set()):
                return False
            self._committing.value = 1
            return True

    @property
    def committing(self) -> bool:
        return bool(self._committing.value)

    def terminate(self, proc, *, force: bool = False) -> bool:
        with self._lock:
            if self._committing.value and not force:
                return False
            self._stopping.value = 1
            if proc.is_alive():
                proc.terminate()
            return True

def _child_main(conn, gate: _CommitGate, payload: dict[str, Any]) -> None:
    signal.signal(signal.SIGTERM, _on_sigterm)
    try:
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
    proc.join(term_grace)
    if proc.is_alive():
        proc.kill()
        proc.join(5)

def _purge_run_journal(run_id: str) -> None:
    from app.core.engine import purge_run_journal

    try:
        purge_run_journal(run_id)
    except Exception:
        logger.warning("failed to purge temporary files of run %s", run_id, exc_info=True)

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
) -> Iterator[dict[str, Any]]:
    from app.core.config import settings

    if cancel_requested is None:
        from app.core.queue import is_cancel_requested

        def cancel_requested() -> bool:
            return is_cancel_requested(run_id)

    max_seconds = settings.RUN_MAX_SECONDS if max_seconds is None else max_seconds
    cancel_grace = settings.RUN_CANCEL_GRACE_SECONDS if cancel_grace is None else cancel_grace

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
    proc.start()
    child_conn.close()

    started = time.monotonic()
    deadline = started + max_seconds
    cancel_deadline: float | None = None
    last_check = started
    last_memory_check = started
    memory_strikes = 0
    wait = min(poll_interval, settings.RUN_MEMORY_POLL_SECONDS) if memory_limit_bytes else poll_interval
    terminal_seen = False
    finished = False
    commit_seen: float | None = None
    deferred_logged = False

    def stop(now: float) -> bool:
        nonlocal commit_seen, deferred_logged
        expired = False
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

            if parent_conn.poll(wait):
                try:
                    message = parent_conn.recv()
                except EOFError:
                    break
                if isinstance(message, dict) and _CONTROL in message:
                    if message[_CONTROL] == "done":
                        finished = True
                        break
                    yield _event("failed", error=message["error"], error_type=message["error_type"])
                    return
                yield message
                if message.get("event") in _TERMINAL:
                    terminal_seen = True
                    finished = True
                    break
            elif not proc.is_alive() and not parent_conn.poll(0):
                break

        proc.join(term_grace)
        code = proc.exitcode
        if not terminal_seen and code not in (0, None):
            hint = " (killed, probably out of memory)" if code == -9 else ""
            yield _event(
                "failed",
                error=f"Run process exited unexpectedly with code {code}{hint}",
                error_type="ProcessCrashed",
            )
    finally:
        if not finished and gate.committing and proc.is_alive():
            proc.join(settings.RUN_COMMIT_GRACE_SECONDS)
        gate.terminate(proc, force=True)
        _wait_stopped(proc, term_grace)
        parent_conn.close()
        if executor == DEFAULT_EXECUTOR:
            _purge_run_journal(run_id)
