import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from tabular_manner.engine.bootstrap import Engine

from app.modules.billing import service as billing_service
from app.core import staging
from app.core.engine import get_engine
from app.core.database import get_db
from app.api.dependencies import get_accessible_workspace, get_editable_workspace
from app.modules.resources import service
from app.modules.resources.schemas import (
    ExportDownloadResponse,
    ExportResourceCreate,
    PresignUploadRequest,
    PresignUploadResponse,
    ResourceListResponse,
    ResourcePreviewResponse,
)
from app.modules.run.schemas import RunRead
from app.modules.workspace.models import Workspace

router = APIRouter(prefix="/workspaces/{workspace_id}/resources", tags=["resources"])

@router.post("/presign-upload", response_model=PresignUploadResponse, status_code=status.HTTP_201_CREATED)
def presign_upload(
    payload: PresignUploadRequest,
    workspace: Workspace = Depends(get_editable_workspace),
    db: Session = Depends(get_db),
):
    """Start an upload: returns a presigned form target and the import run that tracks it.

    \f
    Args:
        payload (PresignUploadRequest): File name, key, format, size and idempotency key.
        workspace (Workspace): Workspace the caller can edit.
        db (Session): DB session.
    Returns:
        PresignUploadResponse: Run id, upload URL/fields and staging key (HTTP 201).
    """
    billing_service.assert_owner_writable(db, workspace.owner_id)
    run, post, staging_key = service.presign_upload(
        db,
        workspace=workspace,
        key=payload.key,
        filename=payload.filename,
        format=payload.format,
        overwrite=payload.overwrite,
        idempotency_key=payload.idempotency_key,
        content_length=payload.content_length,
    )
    return PresignUploadResponse(
        run_id=str(run.id), upload_url=post["url"], upload_fields=post["fields"], staging_key=staging_key
    )

@router.post("/{run_id}/confirm-upload", response_model=RunRead)
def confirm_upload(
    run_id: uuid.UUID,
    workspace: Workspace = Depends(get_editable_workspace),
    db: Session = Depends(get_db),
):
    """Confirm the file was uploaded and queue the import.

    \f
    Args:
        run_id (uuid.UUID): Import run from `presign-upload`.
        workspace (Workspace): Workspace the caller can edit.
        db (Session): DB session.
    Returns:
        RunRead: The queued run.
    """
    billing_service.assert_owner_writable(db, workspace.owner_id)
    return service.confirm_upload(db, workspace=workspace, run_id=run_id)

@router.get("", response_model=ResourceListResponse)
def list_resources(workspace: Workspace = Depends(get_accessible_workspace), engine: Engine = Depends(get_engine)):
    """List dataset keys in the workspace.

    \f
    Args:
        workspace (Workspace): Workspace the caller can access.
        engine (Engine): Running engine.
    Returns:
        ResourceListResponse: Dataset keys.
    """
    return service.list_resources(engine, bucket=str(workspace.id))

@router.get("/{key}", response_model=ResourcePreviewResponse)
def preview_resource(
    key: str,
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    workspace: Workspace = Depends(get_accessible_workspace),
    engine: Engine = Depends(get_engine),
):
    """Preview rows of a dataset.

    \f
    Args:
        key (str): Dataset key.
        limit (int): Rows per page (1-1000).
        offset (int): Rows to skip.
        workspace (Workspace): Workspace the caller can access.
        engine (Engine): Running engine.
    Returns:
        ResourcePreviewResponse: Rows and total row count.
    """
    return service.preview_resource(engine, str(workspace.id), key, limit, offset)

@router.delete("/{key}", status_code=status.HTTP_204_NO_CONTENT)
def delete_resource(
    key: str,
    workspace: Workspace = Depends(get_editable_workspace),
    db: Session = Depends(get_db),
    engine: Engine = Depends(get_engine),
):
    """Delete a dataset.

    \f
    Args:
        key (str): Dataset key.
        workspace (Workspace): Workspace the caller can edit.
        db (Session): DB session.
        engine (Engine): Running engine.
    """
    service.delete_resource(db, engine, workspace.id, key)

@router.post("/{key}/export", response_model=RunRead, status_code=status.HTTP_202_ACCEPTED)
def export_resource(
    key: str,
    payload: ExportResourceCreate,
    workspace: Workspace = Depends(get_editable_workspace),
    db: Session = Depends(get_db),
):
    """Start exporting a dataset to a file (HTTP 202).

    \f
    Args:
        key (str): Dataset key.
        payload (ExportResourceCreate): Output format and idempotency key.
        workspace (Workspace): Workspace the caller can edit.
        db (Session): DB session.
    Returns:
        RunRead: The export run.
    """
    return service.export_resource(
        db, workspace=workspace, key=key, format=payload.format, idempotency_key=payload.idempotency_key
    )

@router.get("/{key}/export/{run_id}/download", response_model=ExportDownloadResponse)
def download_export(
    key: str,
    run_id: uuid.UUID,
    workspace: Workspace = Depends(get_accessible_workspace),
    db: Session = Depends(get_db),
):
    """Get a download link for a finished export.

    \f
    Args:
        key (str): Dataset key (part of the URL; the run decides what is served).
        run_id (uuid.UUID): Export run id.
        workspace (Workspace): Workspace the caller can access.
        db (Session): DB session.
    Returns:
        ExportDownloadResponse: Temporary download URL.
    """
    return ExportDownloadResponse(download_url=service.get_export_download_url(db, workspace=workspace, run_id=run_id))


staging_router = APIRouter(prefix="/staging", tags=["staging"])


@staging_router.post("/{staging_key:path}", status_code=status.HTTP_204_NO_CONTENT)
async def post_staging_file(staging_key: str, file: UploadFile = File(...)):
    """Receive an uploaded file on the local staging backend (stands in for an S3 presigned POST).

    \f
    Args:
        staging_key (str): Key from `presign-upload`.
        file (UploadFile): Multipart file body.
    Raises:
        HTTPException: 404 if local staging is disabled or the key is invalid.
    """
    if not staging.is_local():
        raise HTTPException(status_code=404, detail="Local staging disabled")
    try:
        # Keys that escape the staging root raise ValueError and are reported as plain 404s.
        dest = staging.local_path(staging_key)
    except ValueError:
        raise HTTPException(status_code=404, detail="Staging file not found")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("wb") as f:
        # Stream to disk in 1 MiB chunks so large uploads are not held in memory.
        while chunk := await file.read(1024 * 1024):
            f.write(chunk)


@staging_router.get("/{staging_key:path}")
def download_staging_file(staging_key: str, filename: str | None = Query(None)):
    """Serve a staged file on the local backend (stands in for an S3 presigned GET).

    \f
    Args:
        staging_key (str): Staging key.
        filename (str | None): Download name; defaults to the stored file name.
    Returns:
        FileResponse: The file as an attachment.
    Raises:
        HTTPException: 404 if local staging is disabled or the file is missing.
    """
    if not staging.is_local():
        raise HTTPException(status_code=404, detail="Local staging disabled")
    try:
        target = staging.local_path(staging_key)
    except ValueError:
        raise HTTPException(status_code=404, detail="Staging file not found")
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Staging file not found")
    return FileResponse(path=target, filename=filename or target.name, media_type="application/octet-stream")
