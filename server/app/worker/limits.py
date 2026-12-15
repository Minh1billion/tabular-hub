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
    """Wording for limit messages.

    Returns:
        str: `your plan` when billing is enabled, otherwise `this server`.
    """
    return "your plan" if settings.BILLING_ENABLED else "this server"

def _with_upgrade(text: str) -> str:
    """Finish a limit message with an upgrade hint when billing is enabled.

    Args:
        text (str): Advice without final punctuation.
    Returns:
        str: `<text>, or upgrade your plan.` or `<text>.`
    """
    return f"{text}, or upgrade your plan." if settings.BILLING_ENABLED else f"{text}."

def failed_event(message: str, error_type: str) -> dict[str, Any]:
    """Build a terminal `failed` event.

    Args:
        message (str): User-facing error.
        error_type (str): Machine-readable error class (e.g. `StorageLimitExceeded`).
    Returns:
        dict[str, Any]: Event with timestamp, `error` and `error_type`.
    """
    return {"event": "failed", "ts": datetime.now(timezone.utc).isoformat(), "error": message, "error_type": error_type}

def settle_pipeline_outputs(
    db,
    *,
    run,
    limits: dict,
    size_of: Callable[[str], int | None],
    delete_dataset: Callable[[str], None],
) -> dict | None:
    """After a pipeline finished, record its outputs' sizes and enforce storage limits.

    Args:
        db (Session): DB session; this function commits.
        run (Run): Finished pipeline run (its spec names the output keys).
        limits (dict): Effective plan limits.
        size_of (Callable[[str], int | None]): Stored size of a dataset key; None if it was not written.
        delete_dataset (Callable[[str], None]): Removes a dataset (used to undo over-limit outputs).
    Returns:
        dict | None: None when within limits (usage committed); otherwise a `failed` event
        (StorageLimitExceeded) after deleting the outputs and their usage rows.
    """
    written: dict[str, int] = {}
    for key in output_keys(run.spec):
        size = size_of(key)
        if size is not None:
            written[key] = size
    if not written:
        return None

    for key, size in written.items():
        upsert_resource_usage(db, workspace_id=run.workspace_id, key=key, size_bytes=size)
    # Flush first so the owner's total below includes these outputs; nothing is committed unless the limits hold.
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
            # If a delete fails, its usage row is kept so quota still reflects what is actually stored.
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
    """Enforce the plan's export size limit on a finished export.

    Args:
        limits (dict): Effective plan limits.
        size_of (Callable[[], int]): Size in bytes of the exported file.
        delete_file (Callable[[], None]): Removes the exported file.
    Returns:
        dict | None: None if within the limit; otherwise a `failed` event (ExportTooLarge) after deleting the file.
    """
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
