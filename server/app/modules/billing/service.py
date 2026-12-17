import logging
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import OverQuotaReadOnlyError
from app.modules.billing.models import Subscription
from app.modules.billing.plans import PLAN_LIMITS, machine_limits, run_memory_limit_bytes, run_spill_limit_bytes
from app.modules.billing.schemas import SubscriptionRead
from app.modules.resources.models import ResourceUsage
from app.modules.workspace.models import Workspace

logger = logging.getLogger(__name__)

def get_or_create_subscription(db: Session, user_id: uuid.UUID, *, commit: bool = True) -> Subscription:
    """Get a user's subscription, creating a free one on first use.

    Args:
        db (Session): DB session.
        user_id (uuid.UUID): Plan holder.
        commit (bool): Commit the new row; if False it is only flushed so the caller's transaction owns it.
    Returns:
        Subscription: Existing or new subscription.
    """
    sub = db.query(Subscription).filter(Subscription.user_id == user_id).first()
    if sub:
        return sub
    sub = Subscription(user_id=user_id, tier="free", status="active")
    db.add(sub)
    if commit:
        db.commit()
        db.refresh(sub)
    else:
        db.flush()
    return sub

def _select_subscription_for_update(db: Session, user_id: uuid.UUID) -> Subscription | None:
    """Load a subscription with a row lock (`SELECT ... FOR UPDATE`).

    Args:
        db (Session): DB session.
        user_id (uuid.UUID): Plan holder.
    Returns:
        Subscription | None: Locked row, if it exists.
    """
    return db.query(Subscription).filter(Subscription.user_id == user_id).with_for_update().first()

def lock_subscription(db: Session, user_id: uuid.UUID) -> Subscription:
    """Lock the user's subscription row, creating it if missing; serializes quota-sensitive work per owner.

    Args:
        db (Session): DB session (the lock lasts until the transaction ends).
        user_id (uuid.UUID): Plan holder.
    Returns:
        Subscription: Locked subscription.
    Raises:
        RuntimeError: Row still missing after a concurrent insert attempt.
    """
    sub = _select_subscription_for_update(db, user_id)
    if sub is not None:
        return sub
    db.add(Subscription(user_id=user_id, tier="free", status="active"))
    try:
        db.flush()
    # A concurrent request created the row first; fall through and select it.
    except IntegrityError:
        db.rollback()
    sub = _select_subscription_for_update(db, user_id)
    if sub is None:
        raise RuntimeError("Subscription row missing after insert")
    return sub

def grace_period_ends_at(sub: Subscription) -> datetime | None:
    """When the payment grace period ends.

    Args:
        sub (Subscription): Subscription to inspect.
    Returns:
        datetime | None: `past_due_since + PAST_DUE_GRACE_DAYS`, or None if the subscription is not past due.
    """
    if sub.status != "past_due" or sub.past_due_since is None:
        return None
    since = sub.past_due_since
    if since.tzinfo is None:
        since = since.replace(tzinfo=timezone.utc)
    return since + timedelta(days=settings.PAST_DUE_GRACE_DAYS)

def effective_limits(sub: Subscription, now: datetime | None = None) -> dict:
    """Limits that currently apply to a subscription.

    Args:
        sub (Subscription): Subscription to evaluate.
        now (datetime | None): Time to evaluate at; defaults to the current time.
    Returns:
        dict: Machine limits if billing is disabled; the tier's limits while active/trialing or within the past-due
        grace period; otherwise the free tier's limits.
    """
    if not settings.BILLING_ENABLED:
        return machine_limits()
    if sub.status in ("active", "trialing"):
        return PLAN_LIMITS.get(sub.tier, PLAN_LIMITS["free"])
    ends = grace_period_ends_at(sub)
    if ends is not None and (now or datetime.now(timezone.utc)) < ends:
        return PLAN_LIMITS.get(sub.tier, PLAN_LIMITS["free"])
    return PLAN_LIMITS["free"]

def get_plan_limits(db: Session, user_id: uuid.UUID) -> dict:
    """Effective limits of a user (creating their free subscription if needed).

    Args:
        db (Session): DB session.
        user_id (uuid.UUID): Plan holder (the workspace owner).
    Returns:
        dict: See `effective_limits`.
    """
    return effective_limits(get_or_create_subscription(db, user_id))

def count_owned_workspaces(db: Session, owner_id: uuid.UUID) -> int:
    """Count workspaces a user owns, excluding deleted ones.

    Args:
        db (Session): DB session.
        owner_id (uuid.UUID): Owner.
    Returns:
        int: Number of workspaces.
    """
    return (
        db.query(Workspace)
        .filter(Workspace.owner_id == owner_id, Workspace.deleted_at.is_(None))
        .count()
    )

def get_storage_used(db: Session, owner_id: uuid.UUID) -> int:
    """Total stored dataset size across an owner's workspaces.

    Args:
        db (Session): DB session.
        owner_id (uuid.UUID): Owner.
    Returns:
        int: Bytes used (0 if none).
    """
    return (
        db.query(func.coalesce(func.sum(ResourceUsage.size_bytes), 0))
        .join(Workspace, Workspace.id == ResourceUsage.workspace_id)
        .filter(Workspace.owner_id == owner_id, Workspace.deleted_at.is_(None))
        .scalar()
    )

def public_limits(limits: dict) -> dict:
    """Pick the limits exposed to clients.

    Args:
        limits (dict): Plan limits.
    Returns:
        dict: Workspace, size, storage, run, memory and spill (after their ceilings) and export limits.
    """
    return {
        "max_workspaces": limits["max_workspaces"],
        "max_resource_size_bytes": limits["max_resource_size_bytes"],
        "max_total_storage_bytes": limits["max_total_storage_bytes"],
        "max_active_runs": limits["max_active_runs"],
        "max_run_memory_bytes": run_memory_limit_bytes(limits),
        "max_run_spill_bytes": run_spill_limit_bytes(limits),
        "max_export_bytes": limits["max_export_bytes"],
    }

def _aware(value: datetime) -> datetime:
    """Make a datetime timezone-aware.

    Args:
        value (datetime): Possibly naive datetime (e.g. read from SQLite).
    Returns:
        datetime: Same moment with UTC attached if it was naive.
    """
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)

def sync_over_quota(
    db: Session,
    sub: Subscription,
    *,
    limits: dict,
    workspace_count: int,
    storage_used: int,
    now: datetime | None = None,
) -> datetime | None:
    """Track whether the owner is over their limits and return the read-only deadline.

    Args:
        db (Session): DB session; commits when `over_quota_since` is set or cleared.
        sub (Subscription): Owner's subscription.
        limits (dict): Effective limits.
        workspace_count (int): Workspaces owned.
        storage_used (int): Bytes stored.
        now (datetime | None): Current time override.
    Returns:
        datetime | None: `over_quota_since + OVER_QUOTA_CLEANUP_DAYS`, or None when within limits.
    """
    now = now or datetime.now(timezone.utc)
    over = workspace_count > limits["max_workspaces"] or storage_used > limits["max_total_storage_bytes"]
    if not over:
        if sub.over_quota_since is not None:
            sub.over_quota_since = None
            db.commit()
        return None
    if sub.over_quota_since is None:
        sub.over_quota_since = now
        db.commit()
    return _aware(sub.over_quota_since) + timedelta(days=settings.OVER_QUOTA_CLEANUP_DAYS)

def assert_owner_writable(db: Session, owner_id: uuid.UUID, now: datetime | None = None) -> None:
    """Block writes once an owner has stayed over their limits past the deadline.

    Args:
        db (Session): DB session.
        owner_id (uuid.UUID): Workspace owner.
        now (datetime | None): Current time override.
    Raises:
        OverQuotaReadOnlyError: The deadline has passed. Does nothing when billing is disabled.
    """
    if not settings.BILLING_ENABLED:
        return
    now = now or datetime.now(timezone.utc)
    sub = get_or_create_subscription(db, owner_id)
    deadline = sync_over_quota(
        db,
        sub,
        limits=effective_limits(sub, now),
        workspace_count=count_owned_workspaces(db, owner_id),
        storage_used=get_storage_used(db, owner_id),
        now=now,
    )
    if deadline is not None and now >= deadline:
        raise OverQuotaReadOnlyError(
            "This workspace is read-only because its owner is over their plan limits. "
            "Delete workspaces or datasets to get back under the limits, or upgrade the plan"
        )

def get_subscription_overview(db: Session, owner_id: uuid.UUID) -> SubscriptionRead:
    """Build the subscription summary shown to users.

    Args:
        db (Session): DB session.
        owner_id (uuid.UUID): Plan holder.
    Returns:
        SubscriptionRead: Tier, status, limits, usage, and grace/over-quota deadlines (`read_only` once past them).
    """
    sub = get_or_create_subscription(db, owner_id)
    now = datetime.now(timezone.utc)
    limits = effective_limits(sub, now)
    workspace_count = count_owned_workspaces(db, owner_id)
    storage_used = get_storage_used(db, owner_id)
    deadline = sync_over_quota(
        db, sub, limits=limits, workspace_count=workspace_count, storage_used=storage_used, now=now
    )
    return SubscriptionRead(
        tier=sub.tier,
        status=sub.status,
        current_period_end=sub.current_period_end,
        cancel_at_period_end=sub.cancel_at_period_end,
        grace_period_ends_at=grace_period_ends_at(sub),
        over_quota_deadline=deadline,
        read_only=deadline is not None and now >= deadline,
        workspace_count=workspace_count,
        storage_used_bytes=storage_used,
        **public_limits(limits),
    )
