import os
import shutil
from pathlib import Path

from app.core.config import settings

MB = 1024 * 1024
GB = 1024 * MB
# 2**53 - 1 is the largest integer a JS client can represent exactly, so it doubles as 'no limit' in JSON.
UNLIMITED = 2**53 - 1

# Lowest to highest; change_plan only allows moving up this order.
TIER_ORDER = ["free", "pro", "team"]

# Limits per tier; stripe_price_id is None for free, which has no checkout.
PLAN_LIMITS = {
    "free": {
        "stripe_price_id": None,
        "max_workspaces": 5,
        "max_resource_size_bytes": 100 * MB,
        "max_total_storage_bytes": 1 * GB,
        "max_run_memory_bytes": 1 * GB,
        "max_run_spill_bytes": 2 * GB,
        "max_active_runs": 2,
        "max_export_bytes": 200 * MB,
    },
    "pro": {
        "stripe_price_id": settings.STRIPE_PRICE_ID_PRO,
        "max_workspaces": 20,
        "max_resource_size_bytes": 1 * GB,
        "max_total_storage_bytes": 50 * GB,
        "max_run_memory_bytes": 2 * GB,
        "max_run_spill_bytes": 10 * GB,
        "max_active_runs": 4,
        "max_export_bytes": 2 * GB,
    },
    "team": {
        "stripe_price_id": settings.STRIPE_PRICE_ID_TEAM,
        "max_workspaces": 100,
        "max_resource_size_bytes": 2 * GB,
        "max_total_storage_bytes": 500 * GB,
        "max_run_memory_bytes": 3 * GB,
        "max_run_spill_bytes": 30 * GB,
        "max_active_runs": 8,
        "max_export_bytes": 5 * GB,
    },
}

def _machine_memory_bytes() -> int:
    """Detect the memory available to this process.

    Returns:
        int: Smaller of host RAM and the container (cgroup) limit, in bytes; `UNLIMITED` if neither is readable.
    """
    candidates = []
    try:
        candidates.append(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES"))
    except (AttributeError, ValueError, OSError):
        pass
    try:
        # Inside a container the cgroup limit can be lower than the host's RAM; 'max' (no limit) is not a digit and is
        # skipped.
        raw = Path("/sys/fs/cgroup/memory.max").read_text().strip()
        if raw.isdigit():
            candidates.append(int(raw))
    except OSError:
        pass
    return min(candidates) if candidates else UNLIMITED

def _machine_disk_bytes() -> int:
    """Detect total disk size of the root filesystem.

    Returns:
        int: Size in bytes; `UNLIMITED` if it cannot be read.
    """
    try:
        return shutil.disk_usage("/").total
    except OSError:
        return UNLIMITED

def machine_limits() -> dict:
    """Limits used when billing is disabled (self-hosted): bounded only by the machine.

    Returns:
        dict: Same keys as a `PLAN_LIMITS` entry: unlimited workspaces, disk-sized storage,
        RAM-sized runs, one active run per CPU.
    """
    disk = _machine_disk_bytes()
    return {
        "stripe_price_id": None,
        "max_workspaces": UNLIMITED,
        "max_resource_size_bytes": disk,
        "max_total_storage_bytes": disk,
        "max_run_memory_bytes": _machine_memory_bytes(),
        "max_run_spill_bytes": disk,
        "max_active_runs": os.cpu_count() or 1,
        "max_export_bytes": disk,
    }

def tier_for_price(price_id: str) -> str | None:
    """Map a Stripe price id to a plan tier.

    Args:
        price_id (str): Stripe price id from a subscription item.
    Returns:
        str | None: `free`/`pro`/`team`, or None if the price is not configured.
    """
    for tier, limits in PLAN_LIMITS.items():
        if limits["stripe_price_id"] == price_id:
            return tier
    return None

def run_memory_limit_bytes(limits: dict) -> int:
    """Per-run memory cap.

    Args:
        limits (dict): Plan limits (uses `max_run_memory_bytes`).
    Returns:
        int: Plan cap in bytes, lowered to `RUN_MEMORY_CEILING_MB` when that is set (> 0).
    """
    limit = limits["max_run_memory_bytes"]
    ceiling_mb = settings.RUN_MEMORY_CEILING_MB
    if ceiling_mb > 0:
        limit = min(limit, ceiling_mb * MB)
    return limit

def run_memory_budget_bytes(memory_limit_bytes: int) -> int:
    """Memory at which Polars starts spilling to disk.

    Args:
        memory_limit_bytes (int): The run's memory limit, as returned by `run_memory_limit_bytes`.
    Returns:
        int: `RUN_SPILL_MEMORY_FRACTION` of the limit, at least 1. Polars goes somewhat over its budget, so this has to
        stay clearly below the limit the worker enforces.
    """
    return max(int(memory_limit_bytes * settings.RUN_SPILL_MEMORY_FRACTION), 1)

def run_spill_limit_bytes(limits: dict) -> int:
    """Per-run cap on data spilled to disk.

    Args:
        limits (dict): Plan limits (uses `max_run_spill_bytes`).
    Returns:
        int: Plan cap in bytes, lowered to `RUN_SPILL_CEILING_MB` when that is set (> 0).
    """
    limit = limits["max_run_spill_bytes"]
    ceiling_mb = settings.RUN_SPILL_CEILING_MB
    if ceiling_mb > 0:
        limit = min(limit, ceiling_mb * MB)
    return limit
