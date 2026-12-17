from sqlalchemy import BigInteger, Column, ForeignKey, String, UniqueConstraint

from app.core.database import Base
from app.shared.models import GUID, UUIDPKMixin

class ResourceUsage(Base, UUIDPKMixin):
    """Stored size of one dataset per workspace and key; summed to enforce plan storage limits."""
    __tablename__ = "resource_usage"
    __table_args__ = (
        UniqueConstraint("workspace_id", "key", name="uq_resource_usage_workspace_key"),
    )

    workspace_id = Column(GUID(), ForeignKey("workspaces.id"), nullable=False)
    key = Column(String, nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
