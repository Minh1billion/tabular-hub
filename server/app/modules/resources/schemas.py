from typing import Any

from pydantic import BaseModel, Field

class ResourceListResponse(BaseModel):
    """Keys of the datasets stored in a workspace."""
    keys: list[str]

class ResourcePreviewResponse(BaseModel):
    """One page of rows from a dataset plus its total row count."""
    key: str
    bucket: str | None
    row_count: int
    returned_rows: int
    offset: int
    rows: list[dict[str, Any]]

class ExportResourceCreate(BaseModel):
    """Request to export a dataset to a file; repeated calls with the same `idempotency_key` reuse one run."""
    format: str = "csv"
    idempotency_key: str = Field(min_length=1, max_length=200)

class PresignUploadRequest(BaseModel):
    """Request for an upload slot: target dataset key, file name and format, declared size in bytes."""
    filename: str = Field(min_length=1)
    key: str = Field(min_length=1)
    format: str = "csv"
    overwrite: bool = False
    idempotency_key: str = Field(min_length=1, max_length=200)
    content_length: int = Field(gt=0)

class PresignUploadResponse(BaseModel):
    """Where to upload the file (form POST target) and the import run that tracks it."""
    run_id: str
    upload_url: str
    upload_fields: dict[str, str]
    staging_key: str

class ExportDownloadResponse(BaseModel):
    """Temporary link to download a finished export."""
    download_url: str