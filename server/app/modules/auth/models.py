from sqlalchemy import Column, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.shared.models import GUID, TimestampMixin, UUIDPKMixin

class User(Base, UUIDPKMixin, TimestampMixin):
    """Account identified by a unique email; owns workspaces and at most one subscription."""
    __tablename__ = "users"

    email = Column(String, unique=True, nullable=False, index=True)
    display_name = Column(String, nullable=True)
    avatar_url = Column(String, nullable=True)

    oauth_accounts = relationship(
        "OAuthAccount", back_populates="user", cascade="all, delete-orphan"
    )
    workspaces = relationship(
        "Workspace", back_populates="owner", cascade="all, delete-orphan"
    )
    subscription = relationship(
        "Subscription", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )

class OAuthAccount(Base, UUIDPKMixin, TimestampMixin):
    """Link between a user and an external login (provider + the provider's own user id)."""
    __tablename__ = "oauth_accounts"
    __table_args__ = (
        UniqueConstraint("provider", "provider_user_id", name="uq_oauth_provider_account"),
    )

    user_id = Column(GUID(), ForeignKey("users.id"), nullable=False)
    provider = Column(String, nullable=False)
    provider_user_id = Column(String, nullable=False)
    access_token = Column(String, nullable=True)

    user = relationship("User", back_populates="oauth_accounts")

class RevokedToken(Base):
    """Denylist of signed-out JWT ids (`jti`); rows are safe to purge after `expires_at`."""
    __tablename__ = "revoked_tokens"

    jti = Column(String, primary_key=True)
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
