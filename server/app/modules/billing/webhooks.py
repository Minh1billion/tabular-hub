import logging
import uuid

import stripe
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.modules.billing import service as billing_service
from app.modules.billing import stripe_sync
from app.modules.billing.models import ProcessedWebhookEvent

logger = logging.getLogger(__name__)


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
        local = billing_service.get_or_create_subscription(db, user_id, commit=False)
        if local.stripe_subscription_id and local.stripe_subscription_id != new_id:
            logger.warning("duplicate subscription %s for user %s, cancelling it", new_id, user_id)
            stripe.Subscription.cancel(new_id, invoice_now=True, prorate=True)
        else:
            stripe_sync.sync_subscription(db, new_id, user_id)

    elif event_type in (
        "customer.subscription.created",
        "customer.subscription.updated",
        "customer.subscription.deleted",
    ):
        stripe_sync.sync_subscription(db, data["id"])

    elif event_type in ("invoice.payment_failed", "invoice.paid"):
        sub_id = stripe_sync.invoice_subscription_id(data)
        if sub_id:
            stripe_sync.sync_subscription(db, sub_id)

def handle_webhook_event(db: Session, payload: bytes, sig_header: str) -> None:
    event = stripe.Webhook.construct_event(payload, sig_header, settings.STRIPE_WEBHOOK_SECRET)

    if not _claim_event(db, event["id"]):
        return

    try:
        _dispatch_event(db, event["type"], stripe_sync.as_dict(event["data"]["object"]))
        db.commit()
    except Exception:
        db.rollback()
        raise
