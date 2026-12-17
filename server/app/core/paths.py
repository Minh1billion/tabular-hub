from pathlib import Path

from app.core.config import settings


def staging_root() -> Path:
    """Locate the local directory used to stage uploads/results when the engine backend is `local`.

    Returns:
        Path: Absolute `<ENGINE_STORAGE_ROOT>/.staging` path (not created here).
    """
    return (Path(settings.ENGINE_STORAGE_ROOT) / ".staging").resolve()
