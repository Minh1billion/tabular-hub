from datetime import datetime, timezone


def utcnow() -> datetime:
    """Get the current time.

    Returns:
        datetime: Timezone-aware UTC now.
    """
    return datetime.now(timezone.utc)


def aware(value: datetime) -> datetime:
    """Make a datetime timezone-aware.

    Args:
        value (datetime): Possibly naive datetime (e.g. read from SQLite).
    Returns:
        datetime: Same moment with UTC attached if it was naive.
    """
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
