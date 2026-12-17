from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.shared.models import GUID, TimestampMixin, UUIDPKMixin

class Subscription(Base, UUIDPKMixin, TimestampMixin):
    """A user's billing state (one row per user): tier, Stripe ids, billing period and grace/over-quota timestamps."""
    __tablename__ = "subscriptions"

    user_id = Column(GUID(), ForeignKey("users.id"), nullable=False, unique=True)
    stripe_customer_id = Column(String, nullable=True)
    stripe_subscription_id = Column(String, nullable=True)
    tier = Column(String, nullable=False, default="free")
    status = Column(String, nullable=False, default="active")
    current_period_end = Column(DateTime(timezone=True), nullable=True)
    cancel_at_period_end = Column(Boolean, nullable=False, default=False)
    # Start of the payment grace period (see PAST_DUE_GRACE_DAYS).
    past_due_since = Column(DateTime(timezone=True), nullable=True)
    # When the owner first exceeded their plan limits; workspaces turn read-only after OVER_QUOTA_CLEANUP_DAYS.
    over_quota_since = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="subscription")

class ProcessedWebhookEvent(Base, UUIDPKMixin):
    """Stripe event ids already handled; the unique id makes webhook processing idempotent."""
    __tablename__ = "processed_webhook_events"

    stripe_event_id = Column(String, nullable=False, unique=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
