import logging
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import OverQuotaReadOnlyError
from app.modules.billing.models import Subscription
from app.modules.billing.plans import PLAN_LIMITS, machine_limits, run_memory_limit_bytes
from app.modules.billing.schemas import SubscriptionRead
from app.modules.resources.models import ResourceUsage
from app.modules.workspace.models import Workspace

logger = logging.getLogger(__name__)

def get_or_create_subscription(db: Session, user_id: uuid.UUID, *, commit: bool = True) -> Subscription:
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
    return db.query(Subscription).filter(Subscription.user_id == user_id).with_for_update().first()

def lock_subscription(db: Session, user_id: uuid.UUID) -> Subscription:
    sub = _select_subscription_for_update(db, user_id)
    if sub is not None:
        return sub
    db.add(Subscription(user_id=user_id, tier="free", status="active"))
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
    sub = _select_subscription_for_update(db, user_id)
    if sub is None:
        raise RuntimeError("Subscription row missing after insert")
    return sub

def grace_period_ends_at(sub: Subscription) -> datetime | None:
    if sub.status != "past_due" or sub.past_due_since is None:
        return None
    since = sub.past_due_since
    if since.tzinfo is None:
        since = since.replace(tzinfo=timezone.utc)
    return since + timedelta(days=settings.PAST_DUE_GRACE_DAYS)

def effective_limits(sub: Subscription, now: datetime | None = None) -> dict:
    if not settings.BILLING_ENABLED:
        return machine_limits()
    if sub.status in ("active", "trialing"):
        return PLAN_LIMITS.get(sub.tier, PLAN_LIMITS["free"])
    ends = grace_period_ends_at(sub)
    if ends is not None and (now or datetime.now(timezone.utc)) < ends:
        return PLAN_LIMITS.get(sub.tier, PLAN_LIMITS["free"])
    return PLAN_LIMITS["free"]

def get_plan_limits(db: Session, user_id: uuid.UUID) -> dict:
    return effective_limits(get_or_create_subscription(db, user_id))

def count_owned_workspaces(db: Session, owner_id: uuid.UUID) -> int:
    return (
        db.query(Workspace)
        .filter(Workspace.owner_id == owner_id, Workspace.deleted_at.is_(None))
        .count()
    )

def get_storage_used(db: Session, owner_id: uuid.UUID) -> int:
    return (
        db.query(func.coalesce(func.sum(ResourceUsage.size_bytes), 0))
        .join(Workspace, Workspace.id == ResourceUsage.workspace_id)
        .filter(Workspace.owner_id == owner_id, Workspace.deleted_at.is_(None))
        .scalar()
    )

def public_limits(limits: dict) -> dict:
    return {
        "max_workspaces": limits["max_workspaces"],
        "max_resource_size_bytes": limits["max_resource_size_bytes"],
        "max_total_storage_bytes": limits["max_total_storage_bytes"],
        "max_active_runs": limits["max_active_runs"],
        "max_run_memory_bytes": run_memory_limit_bytes(limits),
        "max_export_bytes": limits["max_export_bytes"],
    }

def _aware(value: datetime) -> datetime:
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
