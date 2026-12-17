from pathlib import Path

import boto3
from botocore.client import Config

from app.core.config import settings

_client = None

def _s3():
    """Lazily create the shared S3 client for the engine's resource bucket.

    Returns:
        botocore.client.S3: Cached client, path-style addressing so MinIO-style endpoints work.
    """
    global _client
    if _client is None:
        _client = boto3.client(
            "s3",
            region_name=settings.ENGINE_S3_REGION,
            endpoint_url=settings.ENGINE_S3_ENDPOINT_URL,
            aws_access_key_id=settings.ENGINE_S3_ACCESS_KEY_ID,
            aws_secret_access_key=settings.ENGINE_S3_SECRET_ACCESS_KEY,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
    return _client

def stored_size(engine, workspace_id, key: str) -> int | None:
    """Look up the stored size of a pushed resource.

    Args:
        engine (Engine): Engine whose object storage holds the resources.
        workspace_id (uuid.UUID | str): Workspace id; used as the bucket name.
        key (str): Resource key as set on the `push_internal` node (without extension).
    Returns:
        int | None: Size in bytes, or None if the resource does not exist.
    """
    repository = engine.object_storage.resource_repository
    try:
        # Resources are stored as <key>.parquet in a bucket named after the workspace id.
        ref = repository.get_object(key=f"{key}.parquet", bucket=str(workspace_id))
    except KeyError:
        return None
    # The repository returns an s3:// URI or a local path depending on ENGINE_BACKEND.
    if ref.startswith("s3://"):
        bucket, _, object_key = ref[len("s3://"):].partition("/")
        return _s3().head_object(Bucket=bucket, Key=object_key)["ContentLength"]
    return Path(ref).stat().st_size

def output_keys(spec: dict) -> list[str]:
    """List the resource keys a pipeline will write.

    Args:
        spec (dict): Pipeline spec with a `nodes` list.
    Returns:
        list[str]: Unique, non-blank `key` params of `push_internal` nodes, in spec order.
    """
    keys: list[str] = []
    for node in spec.get("nodes", []):
        if node.get("type") != "push_internal":
            continue
        key = (node.get("params") or {}).get("key")
        if isinstance(key, str) and key.strip() and key not in keys:
            keys.append(key)
    return keys
