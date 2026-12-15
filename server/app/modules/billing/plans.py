import os
import shutil
from pathlib import Path

from app.core.config import settings

MB = 1024 * 1024
GB = 1024 * MB
UNLIMITED = 2**53 - 1

TIER_ORDER = ["free", "pro", "team"]

PLAN_LIMITS = {
    "free": {
        "stripe_price_id": None,
        "max_workspaces": 5,
        "max_resource_size_bytes": 100 * MB,
        "max_total_storage_bytes": 1 * GB,
        "max_run_memory_bytes": 1 * GB,
        "max_active_runs": 2,
        "max_export_bytes": 200 * MB,
    },
    "pro": {
        "stripe_price_id": settings.STRIPE_PRICE_ID_PRO,
        "max_workspaces": 20,
        "max_resource_size_bytes": 1 * GB,
        "max_total_storage_bytes": 50 * GB,
        "max_run_memory_bytes": 2 * GB,
        "max_active_runs": 4,
        "max_export_bytes": 2 * GB,
    },
    "team": {
        "stripe_price_id": settings.STRIPE_PRICE_ID_TEAM,
        "max_workspaces": 100,
        "max_resource_size_bytes": 2 * GB,
        "max_total_storage_bytes": 500 * GB,
        "max_run_memory_bytes": 3 * GB,
        "max_active_runs": 8,
        "max_export_bytes": 5 * GB,
    },
}

def _machine_memory_bytes() -> int:
    candidates = []
    try:
        candidates.append(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES"))
    except (AttributeError, ValueError, OSError):
        pass
    try:
        raw = Path("/sys/fs/cgroup/memory.max").read_text().strip()
        if raw.isdigit():
            candidates.append(int(raw))
    except OSError:
        pass
    return min(candidates) if candidates else UNLIMITED

def _machine_disk_bytes() -> int:
    try:
        return shutil.disk_usage("/").total
    except OSError:
        return UNLIMITED

def machine_limits() -> dict:
    disk = _machine_disk_bytes()
    return {
        "stripe_price_id": None,
        "max_workspaces": UNLIMITED,
        "max_resource_size_bytes": disk,
        "max_total_storage_bytes": disk,
        "max_run_memory_bytes": _machine_memory_bytes(),
        "max_active_runs": os.cpu_count() or 1,
        "max_export_bytes": disk,
    }

def tier_for_price(price_id: str) -> str | None:
    for tier, limits in PLAN_LIMITS.items():
        if limits["stripe_price_id"] == price_id:
            return tier
    return None

def run_memory_limit_bytes(limits: dict) -> int:
    limit = limits["max_run_memory_bytes"]
    ceiling_mb = settings.RUN_MEMORY_CEILING_MB
    if ceiling_mb > 0:
        limit = min(limit, ceiling_mb * MB)
    return limit
