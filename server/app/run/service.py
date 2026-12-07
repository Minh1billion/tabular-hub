import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, defer

from app.core.exceptions import ConflictError
from app.run.models import Run, RunEvent
from app.workspace.models import Workspace

_VOLATILE_SPEC_KEYS = frozenset({"staging_key", "size_bytes"})

def _spec_fingerprint(spec: Any) -> str:
    if isinstance(spec, dict):
        spec = {k: v for k, v in spec.items() if k not in _VOLATILE_SPEC_KEYS}
    return json.dumps(spec, sort_keys=True, default=str)

def create_run(db: Session, *, workspace: Workspace, spec: dict[str, Any], idempotency_key: str, kind: str = "pipeline", status: str = "queued") -> Run:
    run = Run(workspace_id=workspace.id, kind=kind, spec=spec, status=status, idempotency_key=idempotency_key)
    db.add(run)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = (
            db.query(Run)
            .filter(Run.workspace_id == workspace.id, Run.idempotency_key == idempotency_key)
            .first()
        )
        if existing is None:
            raise
        if existing.kind != kind or _spec_fingerprint(existing.spec) != _spec_fingerprint(spec):
            raise ConflictError("Idempotency key was already used for a different request")
        return existing
    db.refresh(run)
    return run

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