import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import and_, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, defer

from app.core.exceptions import ActiveRunLimitExceededError, ConflictError
from app.modules.billing.models import Subscription
from app.modules.run.models import Run, RunEvent
from app.modules.workspace.models import Workspace

# Filled in by the server, so ignored when checking that an idempotent retry matches the original request.
_VOLATILE_SPEC_KEYS = frozenset({"staging_key", "size_bytes"})

def _spec_fingerprint(spec: Any) -> str:
    """Canonical form of a spec for comparing idempotent requests.

    Args:
        spec (Any): Run spec.
    Returns:
        str: Key-sorted JSON without server-filled keys (`staging_key`, `size_bytes`).
    """
    if isinstance(spec, dict):
        spec = {k: v for k, v in spec.items() if k not in _VOLATILE_SPEC_KEYS}
    return json.dumps(spec, sort_keys=True, default=str)

# Statuses that count against the plan's concurrent-run limit.
_ACTIVE_STATUSES = ("queued", "running", "cancelling")

def _replay_or_conflict(existing: Run, kind: str, spec: dict[str, Any]) -> Run:
    """Resolve a repeated idempotency key.

    Args:
        existing (Run): Run already stored under that key.
        kind (str): Kind of the new request.
        spec (dict[str, Any]): Spec of the new request.
    Returns:
        Run: `existing`, when the request is identical.
    Raises:
        ConflictError: Same key but a different kind or spec.
    """
    if existing.kind != kind or _spec_fingerprint(existing.spec) != _spec_fingerprint(spec):
        raise ConflictError("Idempotency key was already used for a different request")
    return existing

def _find_by_key(db: Session, workspace_id: uuid.UUID, idempotency_key: str) -> Run | None:
    """Find a run by idempotency key.

    Args:
        db (Session): DB session.
        workspace_id (uuid.UUID): Workspace id (keys are unique per workspace).
        idempotency_key (str): Client-supplied key.
    Returns:
        Run | None: Matching run, if any.
    """
    return (
        db.query(Run)
        .filter(Run.workspace_id == workspace_id, Run.idempotency_key == idempotency_key)
        .first()
    )

def count_active_pipeline_runs(db: Session, owner_id: uuid.UUID) -> int:
    """Count an owner's pipeline runs that are queued, running or cancelling, across all their workspaces.

    Args:
        db (Session): DB session.
        owner_id (uuid.UUID): Workspace owner (the plan holder).
    Returns:
        int: Number of active pipeline runs (imports/exports are not counted).
    """
    return (
        db.query(Run)
        .join(Workspace, Workspace.id == Run.workspace_id)
        .filter(Workspace.owner_id == owner_id, Run.kind == "pipeline", Run.status.in_(_ACTIVE_STATUSES))
        .count()
    )

def _reserve_active_slot(db: Session, workspace: Workspace, max_active: int) -> None:
    # Row lock serializes concurrent run starts of one owner, so the limit cannot be exceeded by a race.
    """Ensure the owner is below their concurrent-run limit.

    Args:
        db (Session): DB session; a transaction stays open holding the owner's subscription row lock.
        workspace (Workspace): Workspace the run is for.
        max_active (int): Plan limit of concurrent runs.
    Raises:
        ActiveRunLimitExceededError: Limit reached (the transaction is rolled back).
    """
    db.query(Subscription).filter(Subscription.user_id == workspace.owner_id).with_for_update().first()
    if count_active_pipeline_runs(db, workspace.owner_id) >= max_active:
        db.rollback()
        raise ActiveRunLimitExceededError(
            f"You already have {max_active} runs queued or running. Wait for one to finish before starting another."
        )

def create_run(
    db: Session,
    *,
    workspace: Workspace,
    spec: dict[str, Any],
    idempotency_key: str,
    kind: str = "pipeline",
    status: str = "queued",
    max_active: int | None = None,
) -> Run:
    """Create a run, or return the existing one for a repeated idempotency key.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace the run belongs to.
        spec (dict[str, Any]): Run input (pipeline spec, or import/export parameters).
        idempotency_key (str): Client key; identical retries are safe.
        kind (str): `pipeline`, `import` or `export`.
        status (str): Initial status; `queued`, or `pending_upload` for imports.
        max_active (int | None): Concurrent-run limit to enforce; None skips the check (and the early replay).
    Returns:
        Run: The new run, or the earlier run for the same key.
    Raises:
        ConflictError: Key reused with a different request.
        ActiveRunLimitExceededError: Over the concurrent-run limit.
    """
    if max_active is not None:
        existing = _find_by_key(db, workspace.id, idempotency_key)
        if existing is not None:
            return _replay_or_conflict(existing, kind, spec)
        _reserve_active_slot(db, workspace, max_active)
    run = Run(workspace_id=workspace.id, kind=kind, spec=spec, status=status, idempotency_key=idempotency_key)
    db.add(run)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _find_by_key(db, workspace.id, idempotency_key)
        # Another request with the same idempotency key won the race; replay its run.
        if existing is None:
            raise
        return _replay_or_conflict(existing, kind, spec)
    db.refresh(run)
    return run

def annotate_queue_info(db: Session, runs: list[Run]) -> list[Run]:
    """Attach queue position and load to queued runs for display.

    Args:
        db (Session): DB session.
        runs (list[Run]): Runs to annotate in place.
    Returns:
        list[Run]: Same list; queued runs get `queue_position` (1-based) and `running_count`.
    """
    queued = [run for run in runs if run.status == "queued"]
    if not queued:
        return runs
    # Counted across all workspaces so the user sees overall load.
    running_count = db.query(Run.id).filter(Run.status.in_(("running", "cancelling"))).count()
    for run in queued:
        ahead = (
            db.query(Run.id)
            .filter(
                Run.status == "queued",
                # FIFO by updated_at, with id as tie-breaker.
                or_(Run.updated_at < run.updated_at, and_(Run.updated_at == run.updated_at, Run.id < run.id)),
            )
            .count()
        )
        run.queue_position = ahead + 1
        run.running_count = running_count
    return runs

def list_runs(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    status: str | None = None,
    kind: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> list[Run]:
    # The spec can be large and lists do not need it.
    """List a workspace's runs, newest first.

    Args:
        db (Session): DB session.
        workspace_id (uuid.UUID): Workspace id.
        status (str | None): Only runs with this status.
        kind (str | None): Only runs of this kind.
        limit (int): Page size.
        offset (int): Rows to skip.
    Returns:
        list[Run]: Runs without their `spec` loaded (kept light for lists).
    """
    q = db.query(Run).options(defer(Run.spec)).filter(Run.workspace_id == workspace_id)
    if status:
        q = q.filter(Run.status == status)
    if kind:
        q = q.filter(Run.kind == kind)
    return (
        q.order_by(Run.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

def get_run(db: Session, *, workspace_id: uuid.UUID, run_id: uuid.UUID) -> Run | None:
    """Fetch one run of a workspace.

    Args:
        db (Session): DB session.
        workspace_id (uuid.UUID): Workspace id (prevents reading other workspaces' runs).
        run_id (uuid.UUID): Run id.
    Returns:
        Run | None: The run, or None if not found.
    """
    return db.query(Run).filter(Run.id == run_id, Run.workspace_id == workspace_id).first()

def list_run_events(db: Session, *, run_id: uuid.UUID) -> list[RunEvent]:
    """Read a run's persisted events in order.

    Args:
        db (Session): DB session.
        run_id (uuid.UUID): Run id.
    Returns:
        list[RunEvent]: Events ordered by attempt, then sequence.
    """
    return db.query(RunEvent).filter(RunEvent.run_id == run_id).order_by(RunEvent.attempt, RunEvent.seq).all()

def mark_queued(db: Session, *, run: Run) -> Run:
    """Move an import run from `pending_upload` to `queued`.

    Args:
        db (Session): DB session.
        run (Run): Run to move.
    Returns:
        Run: Refreshed run.
    Raises:
        ConflictError: The run was no longer `pending_upload`.
    """
    updated = (
        db.query(Run)
        # Conditional UPDATE makes the transition atomic against concurrent changes.
        .filter(Run.id == run.id, Run.status == "pending_upload")
        .update({"status": "queued"}, synchronize_session=False)
    )
    db.commit()
    if updated == 0:
        raise ConflictError(f"Run already {run.status}")
    db.refresh(run)
    return run

def fail_stale_pending_uploads(db: Session, *, older_than_seconds: int) -> None:
    """Fail uploads that were never confirmed.

    Args:
        db (Session): DB session.
        older_than_seconds (int): Age after which a `pending_upload` run is abandoned.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=older_than_seconds)
    db.query(Run).filter(Run.status == "pending_upload", Run.created_at < cutoff).update(
        {"status": "failed"}, synchronize_session=False
    )
    db.commit()

def request_cancel_run(db: Session, *, run: Run) -> Run:
    """Cancel a run: queued runs are cancelled at once, running ones become `cancelling`.

    Args:
        db (Session): DB session.
        run (Run): Run to cancel.
    Returns:
        Run: Refreshed run (unchanged if already `cancelling`).
    Raises:
        ConflictError: The run is in a state that cannot be cancelled, or changed concurrently.
    """
    if run.status == "cancelling":
        return run

    if run.status == "queued":
        updated = (
            db.query(Run)
            .filter(Run.id == run.id, Run.status == "queued")
            .update({"status": "cancelled", "cancelled_at": datetime.now(timezone.utc)}, synchronize_session=False)
        )
    elif run.status == "running":
        updated = (
            db.query(Run)
            .filter(Run.id == run.id, Run.status == "running")
            .update({"status": "cancelling"}, synchronize_session=False)
        )
    else:
        raise ConflictError(f"Run already {run.status}")

    db.commit()
    db.refresh(run)
    if updated == 0:
        raise ConflictError(f"Run already {run.status}")
    return run