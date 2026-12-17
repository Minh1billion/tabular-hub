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
    """Fetch the plan limits that apply to a workspace.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace whose owner's plan applies.
    Returns:
        dict: Effective plan limits (e.g. `max_resource_size_bytes`, `max_total_storage_bytes`, `max_export_bytes`).
    """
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
    """Start an import: check limits, create the import run and presign the upload.

    Args:
        db (Session): DB session.
        workspace (Workspace): Target workspace.
        key (str): Dataset key to create or overwrite.
        filename (str): Original file name.
        format (str): File format, e.g. `csv`.
        overwrite (bool): Allow replacing an existing dataset.
        idempotency_key (str): Client token; retries return the same run.
        content_length (int): Declared file size in bytes.
    Returns:
        tuple[Run, dict, str]: Import run (`pending_upload`), presigned POST `{url, fields}`, staging key.
    Raises:
        FileTooLargeError: Above the plan's per-file limit.
        StorageLimitExceededError: Would exceed the owner's total storage.
        ConflictError: The idempotency key belongs to an upload that already progressed.
    """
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
    # create_run is idempotent per idempotency_key, so a retry returns the existing run; reject it if it already
    # moved on.
    if run.status != "pending_upload":
        raise ConflictError(f"Upload already {run.status}")
    staging_key = run.spec["staging_key"]
    post = staging.presign_post(staging_key, limits["max_resource_size_bytes"])
    return run, post, staging_key

def confirm_upload(db: Session, *, workspace: Workspace, run_id: uuid.UUID) -> Run:
    """Finish an import after the browser uploaded the file; re-checks limits and queues the run.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace of the import.
        run_id (uuid.UUID): Import run created by `presign_upload`.
    Returns:
        Run: The run, now queued.
    Raises:
        HTTPException: 404 if no such import run, 400 if the file is not in staging.
        FileTooLargeError: Uploaded file exceeds the per-file limit (the file is deleted).
        StorageLimitExceededError: Would exceed total storage (the file is deleted).
    """
    run = run_service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None or run.kind != "import":
        raise HTTPException(status_code=404, detail="Import run not found")
    if not staging.exists(run.spec["staging_key"]):
        raise HTTPException(status_code=400, detail="Upload not found in staging")

    limits = _get_limits_by_workspace(db, workspace)
    # Re-check with the real object size; the size declared at presign time is client-supplied.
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
    """List dataset keys in a workspace.

    Args:
        engine (Engine): Running engine.
        bucket (str): Workspace id.
    Returns:
        dict: `{"keys": list[str]}`.
    Raises:
        HTTPException: 400 on engine failure.
    """
    result = drain_events(engine.data_resource.list(bucket=bucket))
    if result["event"] == "failed":
        raise HTTPException(status_code=400, detail=result["error"])
    return {"keys": result["data"]["keys"]}

def preview_resource(engine: Engine, bucket: str, key: str, limit: int, offset: int) -> dict:
    """Read a page of rows from a dataset.

    Args:
        engine (Engine): Running engine.
        bucket (str): Workspace id.
        key (str): Dataset key.
        limit (int): Max rows to return.
        offset (int): Rows to skip.
    Returns:
        dict: Engine data with `row_count`, `rows`, etc.
    Raises:
        HTTPException: 404 if the dataset cannot be read.
    """
    result = drain_events(engine.data_resource.get(key, bucket=bucket, limit=limit, offset=offset))
    if result["event"] == "failed":
        raise HTTPException(status_code=404, detail=result["error"])
    return result["data"]

def delete_resource(db: Session, engine: Engine, workspace_id: uuid.UUID, key: str) -> None:
    """Delete a dataset, its usage record, and notify collaborators.

    Args:
        db (Session): DB session.
        engine (Engine): Running engine.
        workspace_id (uuid.UUID): Workspace id.
        key (str): Dataset key.
    Raises:
        HTTPException: 404 if the dataset does not exist.
    """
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
    """Start an export run for a dataset.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace owning the dataset.
        key (str): Dataset key.
        format (str): Output format, e.g. `csv`.
        idempotency_key (str): Client token; retries return the same run.
    Returns:
        Run: Export run (enqueued if it was newly queued).
    Raises:
        PayloadTooLargeError: Dataset exceeds the plan's export limit.
    """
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
    """Get a download link for a completed export.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace of the export.
        run_id (uuid.UUID): Export run id.
    Returns:
        str: Temporary URL; the file name is `<key>.<format>`.
    Raises:
        HTTPException: 404 if not an export of this workspace, 409 if it has not completed.
    """
    run = run_service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None or run.kind != "export":
        raise HTTPException(status_code=404, detail="Export not found")
    if run.status != "completed":
        raise HTTPException(status_code=409, detail=f"Export is {run.status}")
    filename = f"{run.spec['key']}.{run.spec['format']}"
    return staging.presign_get(run.spec["staging_key"], filename)