import logging
import threading
from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.core.queue import requeue_if_unmarked
from app.core.database import SessionLocal
from app.modules.run.models import Run
from app.worker.heartbeat import LIVE_STATUSES, aware as _aware
from app.worker.processor import finalize_run

logger = logging.getLogger("app.worker.watchdog")

def reap_stale_runs(db, *, now: datetime | None = None) -> list[str]:
    """Finalize live runs that timed out or whose worker went silent.

    Args:
        db (Session): DB session.
        now (datetime | None): Time override for tests.
    Returns:
        list[str]: Ids of runs finalized: past `RUN_MAX_SECONDS` -> failed (cancelled if cancelling); silent worker ->
        cancelled if cancelling, failed when attempts are exhausted, otherwise left for redelivery.
    """
    now = now or datetime.now(timezone.utc)
    timeout_cutoff = now - timedelta(seconds=settings.RUN_MAX_SECONDS)
    stale_cutoff = now - timedelta(seconds=settings.RUN_STALE_AFTER_SECONDS)

    rows = (
        db.query(Run.id, Run.status, Run.attempt, Run.started_at, Run.heartbeat_at, Run.updated_at)
        .filter(Run.status.in_(LIVE_STATUSES))
        .all()
    )

    reaped: list[str] = []
    for run_id, status, attempt, started_at, heartbeat_at, updated_at in rows:
        started_at, heartbeat_at, updated_at = _aware(started_at), _aware(heartbeat_at), _aware(updated_at)
        # Fall back through older timestamps for runs that never sent a heartbeat.
        last_seen = heartbeat_at or started_at or updated_at

        if started_at is not None and started_at < timeout_cutoff:
            if status == "cancelling":
                done = finalize_run(db, str(run_id), "cancelled")
            else:
                done = finalize_run(
                    db,
                    str(run_id),
                    "failed",
                    error=f"Run exceeded the {settings.RUN_MAX_SECONDS}s time limit",
                    error_type="RunTimeout",
                )
        elif last_seen is not None and last_seen < stale_cutoff:
            if status == "cancelling":
                done = finalize_run(db, str(run_id), "cancelled")
            # attempt starts at 1 and grows on each start, so attempt - 1 is how many times the run has already executed.
            elif attempt - 1 >= settings.RUN_MAX_ATTEMPTS:
                done = finalize_run(
                    db,
                    str(run_id),
                    "failed",
                    error="Worker stopped responding and no attempts are left",
                    error_type="MaxAttemptsExceeded",
                )
            else:
                continue
        else:
            continue

        if done:
            logger.warning("reaped run %s (was %s)", run_id, status)
            reaped.append(str(run_id))
    return reaped

def requeue_orphaned_runs(db, *, now: datetime | None = None, limit: int = 100) -> list[str]:
    """Re-enqueue queued runs that never reached the queue (or were lost from it).

    Args:
        db (Session): DB session.
        now (datetime | None): Time override for tests.
        limit (int): Maximum runs to check per pass.
    Returns:
        list[str]: Ids re-enqueued (only runs without an enqueue marker are re-added).
    """
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(seconds=settings.RUN_REQUEUE_GRACE_SECONDS)
    run_ids = [
        str(run_id)
        for (run_id,) in db.query(Run.id)
        # A queued run untouched for the grace period and without an enqueue marker was probably lost (Redis flushed,
        # enqueue failed).
        .filter(Run.status == "queued", Run.updated_at < cutoff)
        .order_by(Run.updated_at)
        .limit(limit)
        .all()
    ]

    requeued: list[str] = []
    for run_id in run_ids:
        try:
            if requeue_if_unmarked(run_id):
                logger.warning("re-enqueued orphaned run %s", run_id)
                requeued.append(run_id)
        except Exception:
            logger.exception("failed to re-enqueue run %s", run_id)
    return requeued

class Watchdog:
    """Background thread that periodically finalizes stale runs and re-enqueues orphaned ones."""
    def __init__(self, interval: float = 15.0):
        """Args:
            interval (float): Seconds between passes.
        """
        self._interval = interval
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, name="run-watchdog", daemon=True)

    def _loop(self) -> None:
        """Thread body: run both passes every interval, each with a fresh DB session."""
        while not self._stop.wait(self._interval):
            db = SessionLocal()
            try:
                reap_stale_runs(db)
            except Exception:
                # Keep the thread alive: a failed pass is retried on the next interval.
                logger.exception("watchdog pass failed")
            try:
                requeue_orphaned_runs(db)
            except Exception:
                logger.exception("requeue pass failed")
            finally:
                db.close()

    def start(self) -> None:
        """Start the background thread."""
        self._thread.start()

    def stop(self) -> None:
        """Signal the thread to stop and wait up to 5 seconds for it."""
        self._stop.set()
        self._thread.join(timeout=5)
