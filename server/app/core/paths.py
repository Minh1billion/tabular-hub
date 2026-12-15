from pathlib import Path

from app.core.config import settings


def staging_root() -> Path:
    return (Path(settings.ENGINE_STORAGE_ROOT) / ".staging").resolve()
