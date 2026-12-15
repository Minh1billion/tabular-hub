from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import timedelta

from fastapi import FastAPI, HTTPException

from tabular_manner.engine.bootstrap import Engine
from tabular_manner.engine.infrastructure.tmp_journal import TmpJournal
from tabular_manner.engine.lifecycle import EngineLifecycle, EngineSettings

from app.core.config import settings
from app.core.paths import staging_root

def _allowed_roots() -> tuple[str, ...]:
    if settings.ENGINE_BACKEND == "local":
        return (str(staging_root()),)
    return ()

def _cleanup_interval() -> timedelta | None:
    seconds = settings.ENGINE_CLEANUP_INTERVAL_SECONDS
    return timedelta(seconds=seconds) if seconds > 0 else None

def _build_engine_settings() -> EngineSettings:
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
    global engine_lifecycle
    engine_lifecycle = EngineLifecycle(replace(_build_engine_settings(), cleanup_interval=None, journal_scope=run_id))

def purge_run_journal(run_id: str) -> None:
    TmpJournal(_build_engine_settings().journal_root / run_id).purge()

@asynccontextmanager
async def engine_lifespan(app: FastAPI):
    engine_lifecycle.start()
    try:
        yield
    finally:
        engine_lifecycle.stop()

def get_engine() -> Engine:
    try:
        return engine_lifecycle.engine
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

def drain_events(events) -> dict:
    result = None
    for event in events:
        result = event
    return result