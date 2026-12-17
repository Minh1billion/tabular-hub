import logging
import time
from datetime import datetime, timezone

from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from app.modules.billing import service as billing_service
from app.modules.billing.plans import run_memory_budget_bytes, run_memory_limit_bytes, run_spill_limit_bytes
from app.core.config import settings
from app.core import staging
from app.core.engine import EngineLifecycle, drain_events
from app.core.resource_store import stored_size
from app.core.queue import clear_cancel, is_cancel_requested, publish_event, publish_workspace_event
from app.core.database import SessionLocal
from app.modules.resources.usage import upsert_resource_usage
from app.modules.run.models import Run, RunEvent
from app.worker.execution import execute_events
from app.worker.heartbeat import RunHeartbeat, has_fresh_heartbeat
from app.worker.isolation import run_in_subprocess
from app.worker.limits import check_export_size, settle_pipeline_outputs

logger = logging.getLogger("app.worker.processor")

# Statuses after which a run never changes again.
TERMINAL_STATUSES = ("completed", "failed", "cancelled")

def _next_seq(db, run: Run) -> int:
    """Next event sequence number for a run attempt.

    Args:
        db (Session): DB session.
        run (Run): Run whose current attempt is inspected.
    Returns:
        int: 0 for the first event, otherwise last `seq` + 1.
    """
    last = (
        db.query(func.max(RunEvent.seq))
        .filter(RunEvent.run_id == run.id, RunEvent.attempt == run.attempt)
        .scalar()
    )
    return 0 if last is None else last + 1

def _cleanup_after_terminal(run: Run, run_id: str) -> None:
    """Best-effort cleanup after a run reached a terminal state; failures are only logged.

    Args:
        run (Run): Finished run.
        run_id (str): Run id (used for the Redis cancel flag).
    """
    try:
        clear_cancel(run_id)
    except Exception:
        logger.warning("failed to clear cancel flag for run %s", run_id, exc_info=True)
    if run.kind == "import":
        try:
            staging.delete(run.spec["staging_key"])
        except Exception:
            logger.warning("failed to delete staging object for run %s", run_id, exc_info=True)

def finalize_run(
    db,
    run_id: str,
    status: str,
    *,
    error: str | None = None,
    error_type: str | None = None,
) -> bool:
    """Force a run into a terminal status, record the final event and notify subscribers.

    Args:
        db (Session): DB session.
        run_id (str): Run id.
        status (str): `completed`, `failed` or `cancelled`.
        error (str | None): Error message for failures.
        error_type (str | None): Error class; defaults to `RunError` when `error` is given.
    Returns:
        bool: True if this call finalized the run; False if it was already terminal.
    """
    now = datetime.now(timezone.utc)
    values: dict = {"status": status}
    if status == "cancelled":
        values["cancelled_at"] = now

    updated = (
        db.query(Run)
        # Only non-terminal runs change, so two finalizers racing cannot overwrite each other's result.
        .filter(Run.id == run_id, Run.status.notin_(TERMINAL_STATUSES))
        .update(values, synchronize_session=False)
    )
    if updated == 0:
        db.rollback()
        return False

    run = db.query(Run).filter(Run.id == run_id).first()
    event: dict = {"event": status, "ts": now.isoformat()}
    if error is not None:
        event["error"] = error
        event["error_type"] = error_type or "RunError"

    db.add(RunEvent(run_id=run.id, attempt=run.attempt, seq=_next_seq(db, run), event=status, data=event, ts=now))
    db.commit()

    try:
        publish_event(str(run.id), event)
    except Exception:
        logger.warning("failed to publish %s event for run %s", status, run_id, exc_info=True)
    _cleanup_after_terminal(run, str(run.id))
    return True

def _should_persist_progress(state: dict[str, tuple[float, float | None]], event: dict) -> bool:
    """Throttle `node_progress` events written to the database.

    Args:
        state (dict[str, tuple[float, float | None]]): Per-node `(last_persist_time, last_percent)`; updated when persisting.
        event (dict): Progress event (`node_id`, `rows_processed`, `rows_total`).
    Returns:
        bool: True for events without a node, a node's first event, or when enough time or percent progress has passed.
    """
    node_id = event.get("node_id")
    if node_id is None:
        return True

    now = time.monotonic()
    processed = event.get("rows_processed")
    total = event.get("rows_total")
    # Progress events can arrive many times per second; persisting every one would flood run_events.
    percent = (processed / total * 100) if processed is not None and total else None

    last = state.get(node_id)
    if last is None:
        state[node_id] = (now, percent)
        return True

    last_ts, last_percent = last
    elapsed = now - last_ts
    percent_delta = percent - last_percent if percent is not None and last_percent is not None else None

    should_persist = elapsed >= settings.RUN_PROGRESS_PERSIST_MIN_INTERVAL_SECONDS or (
        percent_delta is not None and percent_delta >= settings.RUN_PROGRESS_PERSIST_MIN_PERCENT
    )
    if should_persist:
        state[node_id] = (now, percent)
    return should_persist

def _record_import_usage(db, run: Run, run_id: str, status: str) -> None:
    """Store the size of a freshly imported dataset for quota accounting.

    Args:
        db (Session): DB session; the caller commits.
        run (Run): Completed import run (spec has `key` and `size_bytes`).
        run_id (str): Run id (for logs).
        status (str): Status to restore on the run if recording fails.
    """
    try:
        upsert_resource_usage(
            db,
            workspace_id=run.workspace_id,
            key=run.spec["key"],
            size_bytes=run.spec["size_bytes"],
        )
    except Exception:
        logger.error("failed to record usage of imported resource for run %s", run_id, exc_info=True)
        db.rollback()
        # rollback() discarded the pending status change, so set it again for the caller's commit.
        run.status = status

def _delete_dataset(engine, bucket: str, key: str) -> None:
    """Delete a dataset through the engine.

    Args:
        engine (Engine): Running engine.
        bucket (str): Workspace id.
        key (str): Dataset key.
    Raises:
        RuntimeError: The engine did not confirm the deletion.
    """
    result = drain_events(engine.data_resource.delete(key, bucket=bucket))
    if result is None or result.get("event") == "failed":
        raise RuntimeError(f"could not delete dataset '{key}': {(result or {}).get('error', 'no result')}")

def _verify_completion_limits(engine_lifecycle: EngineLifecycle, db, run: Run, limits: dict) -> dict | None:
    """Check plan limits on a run that just completed.

    Args:
        engine_lifecycle (EngineLifecycle): Engine used to read dataset sizes.
        db (Session): DB session.
        run (Run): Completed run (pipeline, or export).
        limits (dict): Effective plan limits.
    Returns:
        dict | None: A `failed` event if a limit was exceeded, otherwise None.
    """
    if run.kind == "pipeline":
        engine = engine_lifecycle.engine
        bucket = str(run.workspace_id)
        return settle_pipeline_outputs(
            db,
            run=run,
            limits=limits,
            size_of=lambda key: stored_size(engine, run.workspace_id, key),
            delete_dataset=lambda key: _delete_dataset(engine, bucket, key),
        )
    staging_key = run.spec["staging_key"]
    return check_export_size(
        limits=limits,
        size_of=lambda: staging.size(staging_key),
        delete_file=lambda: staging.delete(staging_key),
    )

def _apply_completion_limits(engine_lifecycle: EngineLifecycle, db, run: Run, limits: dict, event: dict) -> dict:
    """Run the post-completion limit checks, retrying once on database errors.

    Args:
        engine_lifecycle (EngineLifecycle): Engine used to read dataset sizes.
        db (Session): DB session.
        run (Run): Completed run.
        limits (dict): Effective plan limits.
        event (dict): The original `completed` event.
    Returns:
        dict: A `failed` event if over a limit; the original event if fine; or the original event with a `warning`
        if the limits could not be verified.
    """
    for attempt in (1, 2):
        try:
            return _verify_completion_limits(engine_lifecycle, db, run, limits) or event
        except SQLAlchemyError:
            db.rollback()
            if attempt == 1:
                logger.warning("database error while verifying plan limits for run %s, retrying", run.id, exc_info=True)
                continue
            logger.error("could not verify plan limits for run %s", run.id, exc_info=True)
            break
        except Exception:
            logger.error("could not verify plan limits for run %s", run.id, exc_info=True)
            db.rollback()
            break
    # Fail open: if limits could not be verified keep the successful result, but flag it.
    return {**event, "warning": "Plan limits could not be verified for this run"}

def _run_events(
    engine_lifecycle: EngineLifecycle,
    run: Run,
    run_id: str,
    memory_limit_bytes: int | None = None,
    spill_limit_bytes: int | None = None,
):
    # In-process mode shares the worker's engine and cannot enforce memory limits or force-kill a run.
    """Start executing a run and return its event stream.

    Args:
        engine_lifecycle (EngineLifecycle): Engine for in-process execution.
        run (Run): Run to execute.
        run_id (str): Run id.
        memory_limit_bytes (int | None): Memory cap (enforced in subprocess mode only).
        spill_limit_bytes (int | None): Cap on data spilled to disk (subprocess mode only).
    Returns:
        Iterator[dict]: Events; isolated in a subprocess when `RUN_ISOLATION` is `subprocess`.
    """
    if settings.RUN_ISOLATION == "subprocess":
        spill = settings.RUN_SPILL_ENABLED and bool(memory_limit_bytes)
        return run_in_subprocess(
            run_id=run_id,
            kind=run.kind,
            spec=run.spec,
            bucket=str(run.workspace_id),
            memory_limit_bytes=memory_limit_bytes,
            memory_budget_bytes=run_memory_budget_bytes(memory_limit_bytes) if spill else None,
            spill_limit_bytes=spill_limit_bytes if spill else None,
        )
    return execute_events(
        kind=run.kind,
        spec=run.spec,
        bucket=str(run.workspace_id),
        cancel_check=lambda: is_cancel_requested(run_id),
        lifecycle=engine_lifecycle,
    )

def process_task(engine_lifecycle: EngineLifecycle, run_id: str, reclaimed: bool = False) -> bool:
    """Execute one queued run end to end: claim it, stream and persist its events, enforce limits, finalize.

    Args:
        engine_lifecycle (EngineLifecycle): Engine used for in-process runs and dataset size checks.
        run_id (str): Run id from the queue message.
        reclaimed (bool): True if the message was redelivered from another consumer.
    Returns:
        bool: True if the message can be acknowledged (done, skipped or handled); False if the run is still owned by a
        live worker and the message should stay pending.
    """
    db = SessionLocal()
    events = None
    try:
        run = db.query(Run).filter(Run.id == run_id).first()
        if run is None or run.status in TERMINAL_STATUSES:
            return True

        # A redelivered message whose run still heartbeats belongs to a live worker that is just slow to ack; leave it
        # pending.
        if reclaimed and run.status in ("running", "cancelling") and has_fresh_heartbeat(run):
            logger.info("run %s is still owned by a live worker, skipping redelivery", run_id)
            return False

        if reclaimed and run.status == "cancelling":
            finalize_run(db, run_id, "cancelled")
            return True

        if reclaimed and run.status == "running" and run.attempt - 1 >= settings.RUN_MAX_ATTEMPTS:
            finalize_run(
                db,
                run_id,
                "failed",
                error=f"Run abandoned after {settings.RUN_MAX_ATTEMPTS} attempts without finishing",
                error_type="MaxAttemptsExceeded",
            )
            return True

        # Only a redelivered message may take over a 'running' run (its worker died).
        statuses = ["queued", "running"] if reclaimed else ["queued"]
        updated = (
            db.query(Run)
            # Conditional claim: if another worker already took the run, zero rows match and this task is dropped.
            .filter(Run.id == run_id, Run.status.in_(statuses))
            .update(
                {
                    "status": "running",
                    # Incremented in SQL; heartbeats and events are tied to this attempt number.
                    "attempt": Run.attempt + 1,
                    "started_at": datetime.now(timezone.utc),
                    "heartbeat_at": datetime.now(timezone.utc),
                },
                synchronize_session=False,
            )
        )
        db.commit()
        if updated == 0:
            return True

        run = db.query(Run).filter(Run.id == run_id).first()
        limits = billing_service.get_plan_limits(db, run.workspace.owner_id)
        memory_limit = run_memory_limit_bytes(limits)
        spill_limit = run_spill_limit_bytes(limits)
        seq = 0
        progress_state: dict[str, tuple[float, float | None]] = {}

        # Backstop for in-process mode; subprocess mode enforces the time limit itself.
        deadline = time.monotonic() + settings.RUN_MAX_SECONDS
        try:
            with RunHeartbeat(run.id, run.attempt) as heartbeat:
                events = _run_events(engine_lifecycle, run, run_id, memory_limit, spill_limit)
                for event in events:
                    # The run is no longer ours (e.g. the watchdog finalized it); stop writing to it.
                    if heartbeat.lost:
                        logger.warning("run %s was finalized or taken over elsewhere, abandoning", run_id)
                        return True
                    if time.monotonic() > deadline:
                        finalize_run(
                            db,
                            run_id,
                            "failed",
                            error=f"Run exceeded the {settings.RUN_MAX_SECONDS}s time limit",
                            error_type="RunTimeout",
                        )
                        return True

                    # Plan limits are checked after completion because output sizes are only known then; an over-limit result
                    # becomes a failed event.
                    if event["event"] == "completed" and run.kind in ("pipeline", "export"):
                        event = _apply_completion_limits(engine_lifecycle, db, run, limits, event)

                    # Only progress events are throttled; every other event is stored.
                    persist = event["event"] != "node_progress" or _should_persist_progress(progress_state, event)

                    if persist:
                        db.add(
                            RunEvent(
                                run_id=run.id,
                                attempt=run.attempt,
                                seq=seq,
                                event=event["event"],
                                data=event,
                                ts=datetime.fromisoformat(event["ts"]),
                            )
                        )
                        db.commit()
                        seq += 1

                        if event["event"] == "compiled":
                            run.execution_id = event["data"]["execution_id"]
                            db.commit()
                        elif event["event"] in TERMINAL_STATUSES:
                            run.status = event["event"]
                            if event["event"] == "completed" and run.kind == "import":
                                _record_import_usage(db, run, run_id, event["event"])
                            db.commit()
                            if event["event"] == "completed" and run.kind in ("import", "pipeline"):
                                is_import = run.kind == "import"
                                try:
                                    publish_workspace_event(
                                        run.workspace_id,
                                        {
                                            "type": "resource.changed",
                                            "action": "imported" if is_import else "created",
                                            "key": run.spec["key"] if is_import else "",
                                        },
                                    )
                                except Exception:
                                    logger.warning("failed to publish resource.changed for run %s", run_id, exc_info=True)

                    publish_event(str(run.id), event)
        except Exception as exc:
            logger.exception("run %s crashed", run_id)
            db.rollback()
            finalize_run(db, run_id, "failed", error=str(exc) or type(exc).__name__, error_type=type(exc).__name__)
            return True

        # The stream ended: if no terminal event was recorded, decide the final state now.
        db.refresh(run)
        if run.status not in TERMINAL_STATUSES:
            if run.status == "cancelling":
                finalize_run(db, run_id, "cancelled")
            else:
                finalize_run(
                    db,
                    run_id,
                    "failed",
                    error="Engine stopped without reporting a result",
                    error_type="MissingTerminalEvent",
                )
        else:
            _cleanup_after_terminal(run, run_id)
        # Marks the workspace's engine bucket as recently used so idle eviction keeps it.
        engine_lifecycle.touch_bucket(str(run.workspace_id))
        return True
    finally:
        if events is not None and hasattr(events, "close"):
            # Closing the generator triggers run_in_subprocess's cleanup (kill the child, purge temp files), even after an
            # early return.
            events.close()
        db.close()
