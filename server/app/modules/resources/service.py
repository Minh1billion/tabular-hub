import logging
import uuid

from fastapi import HTTPException
from sqlalchemy.orm import Session

from tabular_manner.engine.bootstrap import Engine

from app.modules.billing import service as billing_service
from app.core import staging
from app.core.engine import drain_events
from app.core.exceptions import ConflictError, FileTooLargeError, PayloadTooLargeError, StorageLimitExceededError
from app.core.queue import enqueue_run, publish_workspace_event
from app.shared.units import format_bytes
from app.modules.resources.models import ResourceUsage
from app.modules.run import service as run_service
from app.modules.run.models import Run
from app.modules.workspace.models import Workspace

logger = logging.getLogger("app.modules.resources.service")

def _get_limits_by_workspace(db: Session, workspace: Workspace) -> dict:
    return billing_service.get_plan_limits(db, workspace.owner_id)

def presign_upload(
    db: Session,
    *,
    workspace: Workspace,
    key: str,
    filename: str,
    format: str,
    overwrite: bool,
    idempotency_key: str,
    content_length: int,
) -> tuple[Run, dict, str]:
    limits = _get_limits_by_workspace(db, workspace)
    if content_length > limits["max_resource_size_bytes"]:
        raise FileTooLargeError(f"File exceeds plan limit of {format_bytes(limits['max_resource_size_bytes'])}")

    current_usage = billing_service.get_storage_used(db, workspace.owner_id)
    if current_usage + content_length > limits["max_total_storage_bytes"]:
        raise StorageLimitExceededError(f"Workspace storage limit of {format_bytes(limits['max_total_storage_bytes'])} exceeded")

    run = run_service.create_run(
        db,
        workspace=workspace,
        spec={"key": key, "format": format, "overwrite": overwrite, "staging_key": staging.new_key(str(workspace.id), filename)},
        idempotency_key=idempotency_key,
        kind="import",
        status="pending_upload",
    )
    if run.status != "pending_upload":
        raise ConflictError(f"Upload already {run.status}")
    staging_key = run.spec["staging_key"]
    post = staging.presign_post(staging_key, limits["max_resource_size_bytes"])
    return run, post, staging_key

def confirm_upload(db: Session, *, workspace: Workspace, run_id: uuid.UUID) -> Run:
    run = run_service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None or run.kind != "import":
        raise HTTPException(status_code=404, detail="Import run not found")
    if not staging.exists(run.spec["staging_key"]):
        raise HTTPException(status_code=400, detail="Upload not found in staging")

    limits = _get_limits_by_workspace(db, workspace)
    upload_size = staging.size(run.spec["staging_key"])
    if upload_size > limits["max_resource_size_bytes"]:
        staging.delete(run.spec["staging_key"])
        raise FileTooLargeError(f"File exceeds plan limit of {format_bytes(limits['max_resource_size_bytes'])}")

    current_usage = billing_service.get_storage_used(db, workspace.owner_id)
    if current_usage + upload_size > limits["max_total_storage_bytes"]:
        staging.delete(run.spec["staging_key"])
        raise StorageLimitExceededError(f"Workspace storage limit of {format_bytes(limits['max_total_storage_bytes'])} exceeded")

    run.spec = {**run.spec, "size_bytes": upload_size}
    db.commit()

    run = run_service.mark_queued(db, run=run)
    enqueue_run(str(run.id))
    return run

def list_resources(engine: Engine, bucket: str) -> dict:
    result = drain_events(engine.data_resource.list(bucket=bucket))
    if result["event"] == "failed":
        raise HTTPException(status_code=400, detail=result["error"])
    return {"keys": result["data"]["keys"]}

def preview_resource(engine: Engine, bucket: str, key: str, limit: int, offset: int) -> dict:
    result = drain_events(engine.data_resource.get(key, bucket=bucket, limit=limit, offset=offset))
    if result["event"] == "failed":
        raise HTTPException(status_code=404, detail=result["error"])
    return result["data"]

def delete_resource(db: Session, engine: Engine, workspace_id: uuid.UUID, key: str) -> None:
    bucket = str(workspace_id)
    result = drain_events(engine.data_resource.delete(key, bucket=bucket))
    if result["event"] == "failed":
        raise HTTPException(status_code=404, detail=result["error"])
    db.query(ResourceUsage).filter(ResourceUsage.workspace_id == workspace_id, ResourceUsage.key == key).delete()
    db.commit()
    try:
        publish_workspace_event(workspace_id, {"type": "resource.changed", "action": "deleted", "key": key})
    except Exception:
        logger.warning("failed to publish resource.changed for %s", key, exc_info=True)

def export_resource(db: Session, *, workspace: Workspace, key: str, format: str, idempotency_key: str) -> Run:
    limits = _get_limits_by_workspace(db, workspace)
    usage = db.query(ResourceUsage).filter(ResourceUsage.workspace_id == workspace.id, ResourceUsage.key == key).first()
    if usage is not None and usage.size_bytes > limits["max_export_bytes"]:
        raise PayloadTooLargeError(
            f"Dataset is {format_bytes(usage.size_bytes)}, above the {format_bytes(limits['max_export_bytes'])} export limit of your plan"
        )
    staging_key = staging.new_key(str(workspace.id), f"{key}.{format}")
    run = run_service.create_run(
        db,
        workspace=workspace,
        spec={"key": key, "format": format, "staging_key": staging_key},
        idempotency_key=idempotency_key,
        kind="export",
    )
    if run.status == "queued":
        enqueue_run(str(run.id))
    return run

def get_export_download_url(db: Session, *, workspace: Workspace, run_id: uuid.UUID) -> str:
    run = run_service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None or run.kind != "export":
        raise HTTPException(status_code=404, detail="Export not found")
    if run.status != "completed":
        raise HTTPException(status_code=409, detail=f"Export is {run.status}")
    filename = f"{run.spec['key']}.{run.spec['format']}"
    return staging.presign_get(run.spec["staging_key"], filename)