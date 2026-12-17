from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, JSON, String, UniqueConstraint
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.shared.models import GUID, TimestampMixin, UUIDPKMixin

class Run(Base, UUIDPKMixin, TimestampMixin):
    """Unit of asynchronous work in a workspace: a pipeline execution, a dataset import or an export.

    Unique per (workspace, idempotency_key).
    """
    __tablename__ = "runs"
    __table_args__ = (
        UniqueConstraint("workspace_id", "idempotency_key", name="uq_run_workspace_idempotency_key"),
        Index("ix_runs_status_heartbeat_at", "status", "heartbeat_at"),
        Index("ix_runs_workspace_created_at", "workspace_id", "created_at"),
        Index("ix_runs_workspace_kind_created_at", "workspace_id", "kind", "created_at"),
    )

    workspace_id = Column(GUID(), ForeignKey("workspaces.id"), nullable=False)
    kind = Column(String, nullable=False, default="pipeline")
    spec = Column(JSON, nullable=False)
    # One of: pending_upload, queued, running, cancelling, completed, failed, cancelled.
    status = Column(String, nullable=False, default="queued")
    execution_id = Column(String, nullable=True)
    idempotency_key = Column(String, nullable=False)
    # Execution attempt number (bounded by RUN_MAX_ATTEMPTS); events are keyed by (run, attempt, seq).
    attempt = Column(Integer, nullable=False, default=1)
    cancelled_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    # Refreshed periodically by the worker; the watchdog treats a stale value as a dead worker.
    heartbeat_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    workspace = relationship("Workspace")
    events = relationship("RunEvent", back_populates="run", order_by="RunEvent.seq")

class RunEvent(Base, UUIDPKMixin):
    """Ordered progress event of one run attempt, persisted for history and replay; unique per (run, attempt, seq)."""
    __tablename__ = "run_events"
    __table_args__ = (
        UniqueConstraint("run_id", "attempt", "seq", name="uq_run_event_run_attempt_seq"),
    )

    run_id = Column(GUID(), ForeignKey("runs.id"), nullable=False)
    attempt = Column(Integer, nullable=False)
    seq = Column(Integer, nullable=False)
    event = Column(String, nullable=False)
    data = Column(JSON, nullable=True)
    ts = Column(DateTime(timezone=True), nullable=False)

    run = relationship("Run", back_populates="events")