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

_VOLATILE_SPEC_KEYS = frozenset({"staging_key", "size_bytes"})

def _spec_fingerprint(spec: Any) -> str:
    if isinstance(spec, dict):
        spec = {k: v for k, v in spec.items() if k not in _VOLATILE_SPEC_KEYS}
    return json.dumps(spec, sort_keys=True, default=str)

_ACTIVE_STATUSES = ("queued", "running", "cancelling")

def _replay_or_conflict(existing: Run, kind: str, spec: dict[str, Any]) -> Run:
    if existing.kind != kind or _spec_fingerprint(existing.spec) != _spec_fingerprint(spec):
        raise ConflictError("Idempotency key was already used for a different request")
    return existing

def _find_by_key(db: Session, workspace_id: uuid.UUID, idempotency_key: str) -> Run | None:
    return (
        db.query(Run)
        .filter(Run.workspace_id == workspace_id, Run.idempotency_key == idempotency_key)
        .first()
    )

def count_active_pipeline_runs(db: Session, owner_id: uuid.UUID) -> int:
    return (
        db.query(Run)
        .join(Workspace, Workspace.id == Run.workspace_id)
        .filter(Workspace.owner_id == owner_id, Run.kind == "pipeline", Run.status.in_(_ACTIVE_STATUSES))
        .count()
    )

def _reserve_active_slot(db: Session, workspace: Workspace, max_active: int) -> None:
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
        if existing is None:
            raise
        return _replay_or_conflict(existing, kind, spec)
    db.refresh(run)
    return run

def annotate_queue_info(db: Session, runs: list[Run]) -> list[Run]:
    queued = [run for run in runs if run.status == "queued"]
    if not queued:
        return runs
    running_count = db.query(Run.id).filter(Run.status.in_(("running", "cancelling"))).count()
    for run in queued:
        ahead = (
            db.query(Run.id)
            .filter(
                Run.status == "queued",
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
    return db.query(Run).filter(Run.id == run_id, Run.workspace_id == workspace_id).first()

def list_run_events(db: Session, *, run_id: uuid.UUID) -> list[RunEvent]:
    return db.query(RunEvent).filter(RunEvent.run_id == run_id).order_by(RunEvent.attempt, RunEvent.seq).all()

def mark_queued(db: Session, *, run: Run) -> Run:
    updated = (
        db.query(Run)
        .filter(Run.id == run.id, Run.status == "pending_upload")
        .update({"status": "queued"}, synchronize_session=False)
    )
    db.commit()
    if updated == 0:
        raise ConflictError(f"Run already {run.status}")
    db.refresh(run)
    return run

def fail_stale_pending_uploads(db: Session, *, older_than_seconds: int) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=older_than_seconds)
    db.query(Run).filter(Run.status == "pending_upload", Run.created_at < cutoff).update(
        {"status": "failed"}, synchronize_session=False
    )
    db.commit()

def request_cancel_run(db: Session, *, run: Run) -> Run:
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