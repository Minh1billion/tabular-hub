from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker

from app.core.config import settings

def engine_options(url: str) -> dict:
    """Pick SQLAlchemy engine options for the given database.

    Args:
        url (str): Database URL; only its backend name is inspected.
    Returns:
        dict: Pool kwargs for `create_engine`; empty for SQLite, which has no pool sizing.
    """
    if make_url(url).get_backend_name() == "sqlite":
        return {}
    return {
        "pool_size": settings.DB_POOL_SIZE,
        "max_overflow": settings.DB_MAX_OVERFLOW,
        "pool_timeout": settings.DB_POOL_TIMEOUT_SECONDS,
        "pool_recycle": settings.DB_POOL_RECYCLE_SECONDS,
        # Pre-ping replaces dead pooled connections (e.g. after a DB restart) instead of failing the request.
        "pool_pre_ping": True,
    }

engine = create_engine(settings.DATABASE_URL, **engine_options(settings.DATABASE_URL))
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

def get_db():
    """FastAPI dependency that yields a request-scoped session and always closes it.

    Yields:
        Session: Session bound to the shared engine; callers commit explicitly (autocommit is off).
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
