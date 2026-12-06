import logging
from datetime import datetime, timezone
from typing import Any, Callable

from app.billing import service as billing_service
from app.core.resource_store import output_keys
from app.core.units import format_bytes
from app.resources.models import ResourceUsage

logger = logging.getLogger("app.worker.limits")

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

    existing = {
        row.key: row
        for row in db.query(ResourceUsage)
        .filter(ResourceUsage.workspace_id == run.workspace_id, ResourceUsage.key.in_(list(written)))
        .all()
    }
    for key, size in written.items():
        if key in existing:
            existing[key].size_bytes = size
        else:
            db.add(ResourceUsage(workspace_id=run.workspace_id, key=key, size_bytes=size))
    db.flush()

    problem: str | None = None
    per_dataset = limits["max_resource_size_bytes"]
    for key, size in written.items():
        if size > per_dataset:
            problem = (
                f"Output dataset '{key}' is {format_bytes(size)}, above the {format_bytes(per_dataset)} per-dataset limit of your plan, so it was not saved. "
                "Filter rows or drop columns before saving, or upgrade your plan."
            )
            break
    if problem is None:
        total = billing_service.get_storage_used(db, run.workspace.owner_id)
        if total > limits["max_total_storage_bytes"]:
            problem = (
                f"Saving this output would use {format_bytes(total)} of storage, above the {format_bytes(limits['max_total_storage_bytes'])} limit of your plan, so it was not saved. "
                "Delete datasets you no longer need or upgrade your plan."
            )

    if problem is None:
        db.commit()
        return None

    for key in written:
        try:
            delete_dataset(key)
        except Exception:
            logger.warning("failed to delete over-limit output %s of run %s", key, run.id, exc_info=True)
    db.query(ResourceUsage).filter(ResourceUsage.workspace_id == run.workspace_id, ResourceUsage.key.in_(list(written))).delete(synchronize_session=False)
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
        f"The export is {format_bytes(size)}, above the {format_bytes(cap)} export limit of your plan. "
        "Filter the dataset first, export a smaller format such as Parquet, or upgrade your plan.",
        "ExportTooLarge",
    )
