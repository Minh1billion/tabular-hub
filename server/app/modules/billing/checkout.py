import stripe
from sqlalchemy.orm import Session

from app.modules.billing import service as billing_service
from app.modules.billing import stripe_sync
from app.modules.billing.plans import PLAN_LIMITS, TIER_ORDER
from app.modules.billing.schemas import SubscriptionRead
from app.core.config import settings
from app.core.exceptions import AppError, ConflictError


def list_plans() -> list[dict]:
    """List plans with live prices.

    Returns:
        list[dict]: One entry per tier (`tier`, `label`, `price_cents`, `currency`, `interval` + limits).
        Paid tiers cost one Stripe API call each.
    """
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
                **billing_service.public_limits(limits),
            })
            continue

        price = stripe.Price.retrieve(price_id, expand=["product"])
        plans.append({
            "tier": tier,
            "label": price.product.name,
            "price_cents": price.unit_amount,
            "currency": price.currency,
            "interval": price.recurring.interval if price.recurring else None,
            **billing_service.public_limits(limits),
        })
    return plans

def create_checkout_session(db: Session, user, tier: str) -> str:
    """Start a Stripe Checkout session for a new subscription.

    Args:
        db (Session): DB session.
        user (User): Buyer.
        tier (str): Paid tier to subscribe to.
    Returns:
        str: Checkout URL.
    Raises:
        AppError: Unknown or free tier.
        ConflictError: The user already has a subscription.
    """
    limits = PLAN_LIMITS.get(tier)
    if limits is None or limits["stripe_price_id"] is None:
        raise AppError(f"Unknown plan: {tier}")

    sub = billing_service.get_or_create_subscription(db, user.id)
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
        # The user id is repeated in metadata so webhooks can map events back to the user.
        client_reference_id=str(user.id),
        metadata={"user_id": str(user.id), "tier": tier},
        subscription_data={"metadata": {"user_id": str(user.id), "tier": tier}},
    )
    return session.url

def change_plan(db: Session, user, tier: str) -> SubscriptionRead:
    """Upgrade an existing Stripe subscription right away.

    Args:
        db (Session): DB session.
        user (User): Subscriber.
        tier (str): Target tier; must be higher than the current one.
    Returns:
        SubscriptionRead: Updated overview.
    Raises:
        AppError: Unknown tier, no/ended subscription, not an upgrade, or Stripe rejected the change.
    """
    limits = PLAN_LIMITS.get(tier)
    if limits is None or limits["stripe_price_id"] is None:
        raise AppError(f"Unknown plan: {tier}")

    sub = billing_service.get_or_create_subscription(db, user.id)
    if not sub.stripe_subscription_id:
        raise AppError("No subscription to change. Start one with checkout")
    if TIER_ORDER.index(tier) <= TIER_ORDER.index(sub.tier):
        raise AppError(f"Already on {sub.tier}, which is equal to or higher than {tier}. Use the billing portal to downgrade")

    try:
        current = stripe_sync.as_dict(stripe.Subscription.retrieve(sub.stripe_subscription_id))
        if current["status"] in stripe_sync.ENDED_STATUSES:
            raise AppError("Your subscription has ended. Start a new one with checkout")
        updated = stripe_sync.as_dict(stripe.Subscription.modify(
            sub.stripe_subscription_id,
            items=[{"id": current["items"]["data"][0]["id"], "price": limits["stripe_price_id"]}],
            # Charge the prorated difference now; error_if_incomplete makes the change fail unless payment succeeds.
            proration_behavior="always_invoice",
            payment_behavior="error_if_incomplete",
            cancel_at_period_end=False,
        ))
    except stripe.StripeError as exc:
        raise AppError(f"Could not change plan: {exc.user_message or exc}")

    stripe_sync.apply_stripe_subscription(sub, updated)
    db.commit()
    return billing_service.get_subscription_overview(db, user.id)

def create_portal_session(db: Session, user) -> str:
    """Open the Stripe billing portal for the user.

    Args:
        db (Session): DB session.
        user (User): Subscriber.
    Returns:
        str: Portal URL (returns to `/billing` afterwards).
    Raises:
        AppError: The user has no Stripe customer yet.
    """
    sub = billing_service.get_or_create_subscription(db, user.id)
    if not sub.stripe_customer_id:
        raise AppError("No billing account found")

    session = stripe.billing_portal.Session.create(
        customer=sub.stripe_customer_id,
        return_url=f"{settings.FRONTEND_URL}/billing",
    )
    return session.url
