from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import settings

router = APIRouter(prefix="/features", tags=["features"])

class FeaturesRead(BaseModel):
    """Deployment feature flags exposed to the frontend."""
    auth_enabled: bool
    billing_enabled: bool

@router.get("", response_model=FeaturesRead)
def features():
    """Report which optional features are enabled on this deployment.

    \f
    Returns:
        FeaturesRead: `auth_enabled` and `billing_enabled` flags from the settings.
    """
    return FeaturesRead(auth_enabled=settings.AUTH_ENABLED, billing_enabled=settings.BILLING_ENABLED)
