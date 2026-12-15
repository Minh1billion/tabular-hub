import logging
import os
import socket

import redis

from app.core.config import settings
from app.core.engine import engine_lifecycle
from app.core.queue import ack, claim_idle_tasks, ensure_group, read_tasks
from app.core.database import SessionLocal
from app.modules.run.service import fail_stale_pending_uploads
# Imported only to register every ORM model (they reference each other by name) before any query runs.
from app.modules.auth import models as auth_models
from app.modules.billing import models as billing_models
from app.modules.resources import models as resources_models
from app.modules.workspace import models as workspace_models
from app.worker.processor import process_task
from app.worker.watchdog import Watchdog

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("app.worker")

# Messages pending longer than this are assumed abandoned by a dead worker and taken over.
IDLE_RECLAIM_MS = 60_000

def handle_message(message_id: str, fields: dict, *, reclaimed: bool) -> None:
    """Process one queue message.

    Args:
        message_id (str): Redis stream message id.
        fields (dict): Message fields; must contain `run_id`.
        reclaimed (bool): True if the message was taken over from another (possibly dead) consumer.
    """
    run_id = fields.get("run_id")
    if not run_id:
        logger.error("dropping malformed queue message %s: %r", message_id, fields)
        ack(message_id)
        return
    try:
        ok = process_task(engine_lifecycle, run_id, reclaimed=reclaimed)
    except Exception:
        logger.exception("failed to process run %s", run_id)
        ok = False
    # Unacked messages stay pending and are redelivered later if the run could not be taken.
    if ok:
        ack(message_id)

def run() -> None:
    """Worker main loop: start the engine and watchdog, then consume run tasks until the process stops."""
    engine_lifecycle.start()
    ensure_group()
    consumer = f"{socket.gethostname()}-{os.getpid()}"
    watchdog = Watchdog()
    watchdog.start()
    try:
        while True:
            try:
                messages = claim_idle_tasks(consumer, IDLE_RECLAIM_MS)
                # Tasks taken over from other consumers are flagged so process_task re-checks that the original worker is really
                # gone.
                reclaimed = bool(messages)
                if not messages:
                    messages = read_tasks(consumer)
            # Transient Redis errors: just try again on the next iteration.
            except (redis.exceptions.TimeoutError, redis.exceptions.ConnectionError):
                continue

            for message_id, fields in messages:
                handle_message(message_id, fields, reclaimed=reclaimed)
            engine_lifecycle.evict_idle_buckets()
            db = SessionLocal()
            try:
                fail_stale_pending_uploads(db, older_than_seconds=settings.PENDING_UPLOAD_TTL_SECONDS)
            finally:
                db.close()
    finally:
        watchdog.stop()
        engine_lifecycle.stop()

if __name__ == "__main__":
    run()