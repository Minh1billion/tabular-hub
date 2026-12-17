import logging
import threading
from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.core.database import SessionLocal
from app.modules.run.models import Run

logger = logging.getLogger("app.worker.heartbeat")

# Statuses in which a worker owns the run and must keep heartbeating.
LIVE_STATUSES = ("running", "cancelling")

def aware(value: datetime | None) -> datetime | None:
    """Make a datetime timezone-aware.

    Args:
        value (datetime | None): Possibly naive datetime (e.g. read from SQLite).
    Returns:
        datetime | None: UTC-aware value; None passes through.
    """
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value

def has_fresh_heartbeat(run: Run, now: datetime | None = None) -> bool:
    """Tell whether a run's worker is still alive.

    Args:
        run (Run): Run to inspect.
        now (datetime | None): Time override for tests.
    Returns:
        bool: True if `heartbeat_at` is newer than `RUN_STALE_AFTER_SECONDS`.
    """
    beat = aware(run.heartbeat_at)
    if beat is None:
        return False
    now = now or datetime.now(timezone.utc)
    return beat >= now - timedelta(seconds=settings.RUN_STALE_AFTER_SECONDS)

class RunHeartbeat:
    """Context manager that refreshes a run's `heartbeat_at` in a background thread.

    It also detects when the run is taken away (see `lost`).
    """
    def __init__(self, run_id, attempt: int, interval: float | None = None):
        """Args:
            run_id (uuid.UUID | str): Run to keep alive.
            attempt (int): Attempt number owned by this worker; heartbeats for other attempts are rejected.
            interval (float | None): Seconds between beats; defaults to `RUN_HEARTBEAT_INTERVAL_SECONDS`.
        """
        self._run_id = run_id
        self._attempt = attempt
        self._interval = interval if interval is not None else settings.RUN_HEARTBEAT_INTERVAL_SECONDS
        self._stop = threading.Event()
        self._lost = threading.Event()
        self._thread = threading.Thread(target=self._loop, name=f"heartbeat-{run_id}", daemon=True)

    @property
    def lost(self) -> bool:
        """Whether the run was taken away from this worker.

        Returns:
            bool: True once a beat found the run finalized, requeued or on another attempt.
        """
        return self._lost.is_set()

    def beat(self) -> bool:
        """Send one heartbeat using its own DB session.

        Returns:
            bool: True if the run still belongs to this attempt and is live; False otherwise.
        """
        db = SessionLocal()
        try:
            updated = (
                db.query(Run)
                # Matching on attempt means a worker whose run was requeued as a newer attempt can no longer refresh it.
                .filter(Run.id == self._run_id, Run.attempt == self._attempt, Run.status.in_(LIVE_STATUSES))
                .update({"heartbeat_at": datetime.now(timezone.utc)}, synchronize_session=False)
            )
            db.commit()
            return updated > 0
        finally:
            db.close()

    def _loop(self) -> None:
        """Thread body: beat every interval until stopped; set `lost` and exit if the run is no longer ours."""
        while not self._stop.wait(self._interval):
            try:
                if not self.beat():
                    self._lost.set()
                    return
            # Transient DB errors must not kill the thread (the watchdog acts only after RUN_STALE_AFTER_SECONDS).
            except Exception:
                logger.warning("heartbeat for run %s failed", self._run_id, exc_info=True)

    def __enter__(self) -> "RunHeartbeat":
        """Start the heartbeat thread.

        Returns:
            RunHeartbeat: self, so callers can check `lost`.
        """
        self._thread.start()
        return self

    def __exit__(self, *exc) -> None:
        """Stop the thread and wait up to 5 seconds for it to finish."""
        self._stop.set()
        self._thread.join(timeout=5)
