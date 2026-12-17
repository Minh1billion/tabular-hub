from pathlib import Path
from urllib.parse import quote
import uuid

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from app.core.config import settings
from app.core.paths import staging_root

_client = boto3.client(
    "s3",
    region_name=settings.STAGING_S3_REGION,
    endpoint_url=settings.STAGING_S3_ENDPOINT_URL,
    aws_access_key_id=settings.STAGING_S3_ACCESS_KEY_ID,
    aws_secret_access_key=settings.STAGING_S3_SECRET_ACCESS_KEY,
    config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
)

# Separate client so presigned URLs use the browser-reachable public endpoint while server-side calls use the
# internal one.
_presign_client = boto3.client(
    "s3",
    region_name=settings.STAGING_S3_REGION,
    endpoint_url=settings.STAGING_S3_PUBLIC_ENDPOINT_URL or settings.STAGING_S3_ENDPOINT_URL,
    aws_access_key_id=settings.STAGING_S3_ACCESS_KEY_ID,
    aws_secret_access_key=settings.STAGING_S3_SECRET_ACCESS_KEY,
    config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
)


def _owner_params() -> dict:
    """Return the ``ExpectedBucketOwner`` argument for S3 calls when an owner account is configured.

    Returns:
        dict: ``{"ExpectedBucketOwner": <account id>}`` when configured, otherwise an empty dict.
    """
    owner = settings.STAGING_S3_EXPECTED_BUCKET_OWNER
    return {"ExpectedBucketOwner": owner} if owner else {}


def is_local() -> bool:
    """Tell which staging backend is active.

    Returns:
        bool: True when `ENGINE_BACKEND` is `local` (files on disk), False for S3.
    """
    return settings.ENGINE_BACKEND == "local"


def local_path(key: str) -> Path:
    """Map a staging key to a file path on the local backend.

    Args:
        key (str): Staging key such as `<workspace_id>/<uuid>-<filename>`.
    Returns:
        Path: Absolute path under the staging root.
    Raises:
        ValueError: If the key resolves outside the staging root.
    """
    root = staging_root()
    candidate = (root / key).resolve()
    # Path-traversal guard: rejects keys such as '../x' that escape the staging root.
    if root not in candidate.parents:
        raise ValueError(f"Invalid staging key '{key}'")
    return candidate


def new_key(workspace_id: str, filename: str) -> str:
    """Generate a unique staging key for an upload.

    Args:
        workspace_id (str): Workspace that owns the upload (first path segment).
        filename (str): Original file name, kept as the suffix.
    Returns:
        str: `<workspace_id>/<uuid4>-<filename>`; the uuid prevents collisions.
    """
    return f"{workspace_id}/{uuid.uuid4()}-{filename}"


def presign_post(key: str, max_size_bytes: int) -> dict:
    """Create the upload target the browser posts the file to.

    Args:
        key (str): Staging key to upload to.
        max_size_bytes (int): Maximum allowed upload size; enforced by S3 via content-length-range.
    Returns:
        dict: `{"url": str, "fields": dict}`; local backend returns an API URL and no fields.
    """
    if is_local():
        base = settings.OAUTH_REDIRECT_BASE_URL.rstrip("/")
        return {"url": f"{base}/staging/{quote(key, safe='/')}", "fields": {}}
    return _presign_client.generate_presigned_post(
        Bucket=settings.STAGING_S3_BUCKET_NAME,
        Key=key,
        Conditions=[["content-length-range", 0, max_size_bytes]],
        ExpiresIn=settings.STAGING_URL_TTL_SECONDS,
    )


def presign_get(key: str, filename: str) -> str:
    """Create a temporary download link.

    Args:
        key (str): Staging key to download.
        filename (str): Name shown in the browser's save dialog (sent as attachment).
    Returns:
        str: Local API URL, or a presigned S3 URL valid for `STAGING_URL_TTL_SECONDS`.
    """
    if is_local():
        base = settings.OAUTH_REDIRECT_BASE_URL.rstrip("/")
        return f"{base}/staging/{quote(key, safe='/')}?filename={quote(filename)}"
    return _presign_client.generate_presigned_url(
        "get_object",
        Params={
            "Bucket": settings.STAGING_S3_BUCKET_NAME,
            "Key": key,
            "ResponseContentDisposition": f'attachment; filename="{filename}"',
        },
        ExpiresIn=settings.STAGING_URL_TTL_SECONDS,
    )


def delete(key: str) -> None:
    """Remove a staged file; missing files are ignored on the local backend.

    Args:
        key (str): Staging key to delete.
    """
    if is_local():
        local_path(key).unlink(missing_ok=True)
        return
    _client.delete_object(Bucket=settings.STAGING_S3_BUCKET_NAME, Key=key, **_owner_params())


def exists(key: str) -> bool:
    """Check whether a staged file exists.

    Args:
        key (str): Staging key.
    Returns:
        bool: True if the file is present.
    """
    if is_local():
        return local_path(key).is_file()
    try:
        _client.head_object(Bucket=settings.STAGING_S3_BUCKET_NAME, Key=key, **_owner_params())
        return True
    except ClientError:
        return False


def size(key: str) -> int:
    """Get a staged file's size.

    Args:
        key (str): Staging key.
    Returns:
        int: Size in bytes (S3 raises `ClientError` if the object is missing).
    """
    if is_local():
        return local_path(key).stat().st_size
    head = _client.head_object(Bucket=settings.STAGING_S3_BUCKET_NAME, Key=key, **_owner_params())
    return head["ContentLength"]

def s3_reader_params(key: str) -> dict:
    """Build the S3 connection params the engine's reader node needs for a staged file.

    Args:
        key (str): Staging key to read.
    Returns:
        dict: Bucket, key, region, endpoint and credentials from the staging settings.
    """
    return {
        "bucket_name": settings.STAGING_S3_BUCKET_NAME,
        "key": key,
        "region": settings.STAGING_S3_REGION,
        "endpoint_url": settings.STAGING_S3_ENDPOINT_URL,
        "access_key_id": settings.STAGING_S3_ACCESS_KEY_ID,
        "secret_access_key": settings.STAGING_S3_SECRET_ACCESS_KEY,
        "allow_http": settings.STAGING_S3_ALLOW_HTTP,
    }

def s3_writer_params(key: str) -> dict:
    """Build the S3 params the engine's writer node needs (same target as the reader).

    Args:
        key (str): Staging key to write.
    Returns:
        dict: Same shape as `s3_reader_params`.
    """
    return s3_reader_params(key)