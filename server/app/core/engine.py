from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import timedelta

from fastapi import FastAPI, HTTPException

from tabular_manner.engine.bootstrap import Engine
from tabular_manner.engine.infrastructure.spill import SpillArea, SpillConfig
from tabular_manner.engine.infrastructure.tmp_journal import TmpJournal
from tabular_manner.engine.lifecycle import EngineLifecycle, EngineSettings

from app.core.config import settings
from app.core.paths import staging_root

def _allowed_roots() -> tuple[str, ...]:
    """Filesystem roots the engine may read from.

    Returns:
        tuple[str, ...]: Only the local staging dir for the `local` backend; empty for S3.
    """
    if settings.ENGINE_BACKEND == "local":
        return (str(staging_root()),)
    return ()

def _cleanup_interval() -> timedelta | None:
    """Convert the cleanup setting into a timedelta.

    Returns:
        timedelta | None: Interval between background cleanups; None disables it (setting <= 0).
    """
    seconds = settings.ENGINE_CLEANUP_INTERVAL_SECONDS
    return timedelta(seconds=seconds) if seconds > 0 else None

def _build_engine_settings() -> EngineSettings:
    """Map application settings to the tabular-manner engine configuration.

    Returns:
        EngineSettings: Fresh settings object (backend, storage, S3, cache, cleanup).
    """
    return EngineSettings(
        backend=settings.ENGINE_BACKEND,
        storage_root=settings.ENGINE_STORAGE_ROOT,
        s3_bucket_name=settings.ENGINE_S3_BUCKET_NAME,
        s3_root_prefix=settings.ENGINE_S3_ROOT_PREFIX,
        s3_region=settings.ENGINE_S3_REGION,
        s3_endpoint_url=settings.ENGINE_S3_ENDPOINT_URL,
        s3_access_key_id=settings.ENGINE_S3_ACCESS_KEY_ID,
        s3_secret_access_key=settings.ENGINE_S3_SECRET_ACCESS_KEY,
        s3_allow_http=settings.ENGINE_S3_ALLOW_HTTP,
        max_cached_graphs=settings.ENGINE_MAX_CACHED_GRAPHS,
        allowed_roots=_allowed_roots(),
        bucket_idle_ttl=(
            timedelta(seconds=settings.ENGINE_BUCKET_IDLE_TTL_SECONDS)
            if settings.ENGINE_BUCKET_IDLE_TTL_SECONDS is not None
            else None
        ),
        cleanup_interval=_cleanup_interval(),
        cleanup_min_age=timedelta(seconds=settings.ENGINE_CLEANUP_MIN_AGE_SECONDS),
    )

engine_lifecycle = EngineLifecycle(_build_engine_settings())

def scope_to_run(run_id: str) -> None:
    # Rebinds the module-level lifecycle that get_engine() and engine_lifespan() read from.
    """Replace the global engine lifecycle with one scoped to a single run.

    The scoped engine keeps its temp-file journal under `run_id` and disables background cleanup.

    Args:
        run_id (str): Id of the run this process is about to execute.
    """
    global engine_lifecycle
    engine_lifecycle = EngineLifecycle(replace(_build_engine_settings(), cleanup_interval=None, journal_scope=run_id))

def purge_run_journal(run_id: str) -> None:
    """Delete the temp-file journal left behind by a run.

    Args:
        run_id (str): Id of the run whose journal directory should be purged.
    """
    TmpJournal(_build_engine_settings().journal_root / run_id).purge()

@asynccontextmanager
async def engine_lifespan(app: FastAPI):
    """FastAPI lifespan hook: start the engine on startup and stop it on shutdown.

    Args:
        app (FastAPI): Application being started (unused).
    """
    engine_lifecycle.start()
    try:
        yield
    finally:
        engine_lifecycle.stop()

def get_engine() -> Engine:
    """FastAPI dependency returning the running engine.

    Returns:
        Engine: The shared engine instance.
    Raises:
        HTTPException: 503 if the engine has not been started.
    """
    try:
        return engine_lifecycle.engine
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

def drain_events(events) -> dict:
    """Consume an engine event stream to completion.

    Args:
        events (Iterable[dict]): Progress/result events yielded by the engine.
    Returns:
        dict | None: The last event (final state), or None if the stream was empty.
    """
    result = None
    for event in events:
        result = event
    return result

def run_spill_config(run_id: str, *, memory_budget_bytes: int | None, disk_budget_bytes: int | None) -> SpillConfig:
    """Out-of-core settings and spill folder of one run.

    Args:
        run_id (str): Run id, the name of the run's spill folder.
        memory_budget_bytes (int | None): Memory at which Polars starts spilling; None keeps the Polars default.
        disk_budget_bytes (int | None): Spilled data above this fails the run; None keeps the Polars default.
    Returns:
        SpillConfig: Settings to apply while the run's process is started.
    """
    configured = replace(
        _build_engine_settings(), memory_budget_bytes=memory_budget_bytes, disk_budget_bytes=disk_budget_bytes
    )
    return configured.spill_config(run_id)

def purge_run_spill(run_id: str) -> None:
    """Delete the spill files left behind by a run.

    Args:
        run_id (str): Id of the run whose spill folder should be purged.
    """
    SpillArea(_build_engine_settings().spill_root).purge(run_id)
