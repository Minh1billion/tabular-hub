import uuid
from datetime import datetime, timezone

import stripe
from sqlalchemy.orm import Session

from app.core.config import settings
from app.modules.billing import service as billing_service
from app.modules.billing.models import Subscription
from app.modules.billing.plans import tier_for_price

stripe.api_key = settings.STRIPE_SECRET_KEY

ENDED_STATUSES = ("canceled", "incomplete_expired")


def as_dict(obj):
    return obj.to_dict() if hasattr(obj, "to_dict") else obj

def period_end(stripe_sub) -> datetime | None:
    ts = stripe_sub.get("current_period_end")
    if ts is None:
        items = stripe_sub["items"]["data"]
        ts = items[0].get("current_period_end") if items else None
    return datetime.fromtimestamp(ts, tz=timezone.utc) if ts is not None else None

def apply_stripe_subscription(sub: Subscription, stripe_sub) -> None:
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
    sub.current_period_end = period_end(stripe_sub)

def release_subscription(sub: Subscription) -> None:
    sub.tier = "free"
    sub.status = "canceled"
    sub.stripe_subscription_id = None
    sub.past_due_since = None

def find_local_subscription(db: Session, stripe_sub, user_id: uuid.UUID | None) -> Subscription | None:
    sub = db.query(Subscription).filter(Subscription.stripe_subscription_id == stripe_sub["id"]).first()
    if sub:
        return sub
    if user_id is None:
        raw = (stripe_sub.get("metadata") or {}).get("user_id")
        user_id = uuid.UUID(raw) if raw else None
    if user_id is None:
        return None
    candidate = billing_service.get_or_create_subscription(db, user_id, commit=False)
    return candidate if candidate.stripe_subscription_id is None else None

def sync_subscription(db: Session, stripe_sub_id: str, user_id: uuid.UUID | None = None) -> None:
    stripe_sub = as_dict(stripe.Subscription.retrieve(stripe_sub_id))
    sub = find_local_subscription(db, stripe_sub, user_id)
    if sub is None:
        return
    if stripe_sub["status"] in ENDED_STATUSES:
        if sub.stripe_subscription_id == stripe_sub["id"]:
            release_subscription(sub)
        return
    apply_stripe_subscription(sub, stripe_sub)

def invoice_subscription_id(invoice) -> str | None:
    direct = invoice.get("subscription")
    if direct:
        return direct if isinstance(direct, str) else direct.get("id")
    details = (invoice.get("parent") or {}).get("subscription_details") or {}
    return details.get("subscription")
