import logging
from datetime import datetime, timezone
from typing import Any, Callable

from app.core.config import settings
from app.core.resource_store import output_keys
from app.modules.billing import service as billing_service
from app.modules.resources.models import ResourceUsage
from app.modules.resources.usage import upsert_resource_usage
from app.shared.units import format_bytes

logger = logging.getLogger("app.worker.limits")

def _scope() -> str:
    return "your plan" if settings.BILLING_ENABLED else "this server"

def _with_upgrade(text: str) -> str:
    return f"{text}, or upgrade your plan." if settings.BILLING_ENABLED else f"{text}."

def failed_event(message: str, error_type: str) -> dict[str, Any]:
    return {"event": "failed", "ts": datetime.now(timezone.utc).isoformat(), "error": message, "error_type": error_type}

def settle_pipeline_outputs(
    db,
    *,
    run,
    limits: dict,
    size_of: Callable[[str], int | None],
    delete_dataset: Callable[[str], None],
) -> dict | None:
    written: dict[str, int] = {}
    for key in output_keys(run.spec):
        size = size_of(key)
        if size is not None:
            written[key] = size
    if not written:
        return None

    for key, size in written.items():
        upsert_resource_usage(db, workspace_id=run.workspace_id, key=key, size_bytes=size)
    db.flush()

    problem: str | None = None
    per_dataset = limits["max_resource_size_bytes"]
    for key, size in written.items():
        if size > per_dataset:
            problem = (
                f"Output dataset '{key}' is {format_bytes(size)}, above the {format_bytes(per_dataset)} per-dataset limit of {_scope()}, so it was not saved. "
                + _with_upgrade("Filter rows or drop columns before saving")
            )
            break
    if problem is None:
        total = billing_service.get_storage_used(db, run.workspace.owner_id)
        if total > limits["max_total_storage_bytes"]:
            problem = (
                f"Saving this output would use {format_bytes(total)} of storage, above the {format_bytes(limits['max_total_storage_bytes'])} limit of {_scope()}, so it was not saved. "
                + _with_upgrade("Delete datasets you no longer need")
            )

    if problem is None:
        db.commit()
        return None

    deleted: list[str] = []
    for key in written:
        try:
            delete_dataset(key)
            deleted.append(key)
        except Exception:
            logger.error("failed to delete over-limit output %s of run %s, keeping its usage record", key, run.id, exc_info=True)
    if deleted:
        db.query(ResourceUsage).filter(ResourceUsage.workspace_id == run.workspace_id, ResourceUsage.key.in_(deleted)).delete(synchronize_session=False)
    db.commit()
    return failed_event(problem, "StorageLimitExceeded")

def check_export_size(
    *,
    limits: dict,
    size_of: Callable[[], int],
    delete_file: Callable[[], None],
) -> dict | None:
    size = size_of()
    cap = limits["max_export_bytes"]
    if size <= cap:
        return None
    try:
        delete_file()
    except Exception:
        logger.warning("failed to delete over-limit export file", exc_info=True)
    return failed_event(
        f"The export is {format_bytes(size)}, above the {format_bytes(cap)} export limit of {_scope()}. "
        + _with_upgrade("Filter the dataset first or export a smaller format such as Parquet"),
        "ExportTooLarge",
    )
