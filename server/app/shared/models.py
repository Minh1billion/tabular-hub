import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.types import CHAR, TypeDecorator

class GUID(TypeDecorator):
    """Portable UUID column: native UUID on PostgreSQL, 32-char hex string elsewhere (e.g. SQLite in tests)."""
    impl = CHAR
    cache_ok = True

    def load_dialect_impl(self, dialect):
        """Choose the DB column type for the current dialect.

        Args:
            dialect (Dialect): Active SQLAlchemy dialect.
        Returns:
            TypeEngine: `UUID` on PostgreSQL, otherwise `CHAR(32)`.
        """
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PGUUID())
        # Non-PostgreSQL backends store UUIDs as 32-char hex strings.
        return dialect.type_descriptor(CHAR(32))

    def process_bind_param(self, value, dialect):
        """Convert a Python value to its database representation.

        Args:
            value (uuid.UUID | str | None): UUID object or UUID-like string.
            dialect (Dialect): Active dialect.
        Returns:
            str | None: Canonical string on PostgreSQL, 32-char hex elsewhere; None passes through.
        """
        if value is None:
            return value
        if dialect.name == "postgresql":
            return str(value)
        if not isinstance(value, uuid.UUID):
            value = uuid.UUID(str(value))
        return value.hex

    def process_result_value(self, value, dialect):
        """Convert a database value back to `uuid.UUID`.

        Args:
            value (uuid.UUID | str | None): Raw column value.
            dialect (Dialect): Active dialect.
        Returns:
            uuid.UUID | None: Parsed UUID; None passes through.
        """
        if value is None:
            return value
        if isinstance(value, uuid.UUID):
            return value
        return uuid.UUID(value)

class UUIDPKMixin:
    """Adds a UUID primary key `id`, generated client-side with uuid4."""
    id = Column(GUID(), primary_key=True, default=uuid.uuid4)

class TimestampMixin:
    """Adds a timezone-aware `created_at` column defaulting to the current UTC time."""
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
