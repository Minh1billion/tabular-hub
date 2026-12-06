from app.config import settings

MB = 1024 * 1024
GB = 1024 * MB

TIER_ORDER = ["free", "pro", "team"]

PLAN_LIMITS = {
    "free": {
        "stripe_price_id": None,
        "max_workspaces": 3,
        "max_resource_size_bytes": 50 * 1024 * 1024,
        "max_total_storage_bytes": 500 * 1024 * 1024,
        "max_run_memory_bytes": 1 * GB,
        "max_export_bytes": 200 * MB,
    },
    "pro": {
        "stripe_price_id": settings.STRIPE_PRICE_ID_PRO,
        "max_workspaces": 10,
        "max_resource_size_bytes": 500 * 1024 * 1024,
        "max_total_storage_bytes": 20 * 1024 * 1024 * 1024,
        "max_run_memory_bytes": 2 * GB,
        "max_export_bytes": 2 * GB,
    },
    "team": {
        "stripe_price_id": settings.STRIPE_PRICE_ID_TEAM,
        "max_workspaces": 50,
        "max_resource_size_bytes": 2 * 1024 * 1024 * 1024,
        "max_total_storage_bytes": 200 * 1024 * 1024 * 1024,
        "max_run_memory_bytes": 3 * GB,
        "max_export_bytes": 5 * GB,
    },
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
