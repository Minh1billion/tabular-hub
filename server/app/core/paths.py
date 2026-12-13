from pathlib import Path

from app.config import settings


def staging_root() -> Path:
    return (Path(settings.ENGINE_STORAGE_ROOT) / ".staging").resolve()
