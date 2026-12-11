import uuid
from datetime import datetime, timedelta, timezone

import logging

import stripe
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.billing.models import ProcessedWebhookEvent, Subscription
from app.billing.plans import PLAN_LIMITS, TIER_ORDER, machine_limits, run_memory_limit_bytes, tier_for_price
from app.billing.schemas import SubscriptionRead
from app.config import settings
from app.core.exceptions import AppError, ConflictError, OverQuotaReadOnlyError
from app.resources.models import ResourceUsage
from app.workspace.models import Workspace

stripe.api_key = settings.STRIPE_SECRET_KEY

logger = logging.getLogger(__name__)

ENDED_STATUSES = ("canceled", "incomplete_expired")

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

def list_plans() -> list[dict]:
    plans = []
    for tier, limits in PLAN_LIMITS.items():
        price_id = limits["stripe_price_id"]
        if price_id is None:
            plans.append({
                "tier": tier,
                "label": tier.capitalize(),
                "price_cents": 0,
                "currency": "usd",
                "interval": None,
                **public_limits(limits),
            })
            continue

        price = stripe.Price.retrieve(price_id, expand=["product"])
        plans.append({
            "tier": tier,
            "label": price.product.name,
            "price_cents": price.unit_amount,
            "currency": price.currency,
            "interval": price.recurring.interval if price.recurring else None,
            **public_limits(limits),
        })
    return plans

def create_checkout_session(db: Session, user, tier: str) -> str:
    limits = PLAN_LIMITS.get(tier)
    if limits is None or limits["stripe_price_id"] is None:
        raise AppError(f"Unknown plan: {tier}")

    sub = get_or_create_subscription(db, user.id)
    if sub.stripe_subscription_id:
        raise ConflictError("You already have a subscription. Change plan or manage billing instead of starting a new checkout")

    if not sub.stripe_customer_id:
        customer = stripe.Customer.create(email=user.email, metadata={"user_id": str(user.id)})
        sub.stripe_customer_id = customer.id
        db.commit()

    session = stripe.checkout.Session.create(
        customer=sub.stripe_customer_id,
        mode="subscription",
        line_items=[{"price": limits["stripe_price_id"], "quantity": 1}],
        success_url=f"{settings.FRONTEND_URL}/billing?checkout=success",
        cancel_url=f"{settings.FRONTEND_URL}/billing?checkout=cancel",
        client_reference_id=str(user.id),
        metadata={"user_id": str(user.id), "tier": tier},
        subscription_data={"metadata": {"user_id": str(user.id), "tier": tier}},
    )
    return session.url

def change_plan(db: Session, user, tier: str) -> SubscriptionRead:
    limits = PLAN_LIMITS.get(tier)
    if limits is None or limits["stripe_price_id"] is None:
        raise AppError(f"Unknown plan: {tier}")

    sub = get_or_create_subscription(db, user.id)
    if not sub.stripe_subscription_id:
        raise AppError("No subscription to change. Start one with checkout")
    if TIER_ORDER.index(tier) <= TIER_ORDER.index(sub.tier):
        raise AppError(f"Already on {sub.tier}, which is equal to or higher than {tier}. Use the billing portal to downgrade")

    try:
        current = _as_dict(stripe.Subscription.retrieve(sub.stripe_subscription_id))
        if current["status"] in ENDED_STATUSES:
            raise AppError("Your subscription has ended. Start a new one with checkout")
        updated = _as_dict(stripe.Subscription.modify(
            sub.stripe_subscription_id,
            items=[{"id": current["items"]["data"][0]["id"], "price": limits["stripe_price_id"]}],
            proration_behavior="always_invoice",
            payment_behavior="error_if_incomplete",
            cancel_at_period_end=False,
        ))
    except stripe.StripeError as exc:
        raise AppError(f"Could not change plan: {exc.user_message or exc}")

    _apply_stripe_subscription(sub, updated)
    db.commit()
    return get_subscription_overview(db, user.id)

def create_portal_session(db: Session, user) -> str:
    sub = get_or_create_subscription(db, user.id)
    if not sub.stripe_customer_id:
        raise AppError("No billing account found")

    session = stripe.billing_portal.Session.create(
        customer=sub.stripe_customer_id,
        return_url=f"{settings.FRONTEND_URL}/billing",
    )
    return session.url

def _as_dict(obj):
    return obj.to_dict() if hasattr(obj, "to_dict") else obj

def _period_end(stripe_sub) -> datetime | None:
    ts = stripe_sub.get("current_period_end")
    if ts is None:
        items = stripe_sub["items"]["data"]
        ts = items[0].get("current_period_end") if items else None
    return datetime.fromtimestamp(ts, tz=timezone.utc) if ts is not None else None

def _apply_stripe_subscription(sub: Subscription, stripe_sub) -> None:
    sub.stripe_subscription_id = stripe_sub["id"]
    tier = tier_for_price(stripe_sub["items"]["data"][0]["price"]["id"])
    if tier:
        sub.tier = tier
    if stripe_sub["status"] != "past_due":
        sub.past_due_since = None
    elif sub.status != "past_due" or sub.past_due_since is None:
        sub.past_due_since = datetime.now(timezone.utc)
    sub.status = stripe_sub["status"]
    sub.cancel_at_period_end = stripe_sub["cancel_at_period_end"]
    sub.current_period_end = _period_end(stripe_sub)

def _release_subscription(sub: Subscription) -> None:
    sub.tier = "free"
    sub.status = "canceled"
    sub.stripe_subscription_id = None
    sub.past_due_since = None

def _find_local_subscription(db: Session, stripe_sub, user_id: uuid.UUID | None) -> Subscription | None:
    sub = db.query(Subscription).filter(Subscription.stripe_subscription_id == stripe_sub["id"]).first()
    if sub:
        return sub
    if user_id is None:
        raw = (stripe_sub.get("metadata") or {}).get("user_id")
        user_id = uuid.UUID(raw) if raw else None
    if user_id is None:
        return None
    candidate = get_or_create_subscription(db, user_id, commit=False)
    return candidate if candidate.stripe_subscription_id is None else None

def _sync_subscription(db: Session, stripe_sub_id: str, user_id: uuid.UUID | None = None) -> None:
    stripe_sub = _as_dict(stripe.Subscription.retrieve(stripe_sub_id))
    sub = _find_local_subscription(db, stripe_sub, user_id)
    if sub is None:
        return
    if stripe_sub["status"] in ENDED_STATUSES:
        if sub.stripe_subscription_id == stripe_sub["id"]:
            _release_subscription(sub)
        return
    _apply_stripe_subscription(sub, stripe_sub)

def _invoice_subscription_id(invoice) -> str | None:
    direct = invoice.get("subscription")
    if direct:
        return direct if isinstance(direct, str) else direct.get("id")
    details = (invoice.get("parent") or {}).get("subscription_details") or {}
    return details.get("subscription")

def _claim_event(db: Session, event_id: str) -> bool:
    try:
        with db.begin_nested():
            db.add(ProcessedWebhookEvent(stripe_event_id=event_id))
    except IntegrityError:
        return False
    return True

def _dispatch_event(db: Session, event_type: str, data) -> None:
    if event_type == "checkout.session.completed":
        user_id = uuid.UUID(data["metadata"]["user_id"])
        new_id = data["subscription"]
        local = get_or_create_subscription(db, user_id, commit=False)
        if local.stripe_subscription_id and local.stripe_subscription_id != new_id:
            logger.warning("duplicate subscription %s for user %s, cancelling it", new_id, user_id)
            stripe.Subscription.cancel(new_id, invoice_now=True, prorate=True)
        else:
            _sync_subscription(db, new_id, user_id)

    elif event_type in (
        "customer.subscription.created",
        "customer.subscription.updated",
        "customer.subscription.deleted",
    ):
        _sync_subscription(db, data["id"])

    elif event_type in ("invoice.payment_failed", "invoice.paid"):
        sub_id = _invoice_subscription_id(data)
        if sub_id:
            _sync_subscription(db, sub_id)

def handle_webhook_event(db: Session, payload: bytes, sig_header: str) -> None:
    event = stripe.Webhook.construct_event(payload, sig_header, settings.STRIPE_WEBHOOK_SECRET)

    if not _claim_event(db, event["id"]):
        return

    try:
        _dispatch_event(db, event["type"], _as_dict(event["data"]["object"]))
        db.commit()
    except Exception:
        db.rollback()
        raise
