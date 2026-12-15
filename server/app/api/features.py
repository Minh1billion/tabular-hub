from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import settings

router = APIRouter(prefix="/features", tags=["features"])

class FeaturesRead(BaseModel):
    auth_enabled: bool
    billing_enabled: bool

@router.get("", response_model=FeaturesRead)
def features():
    return FeaturesRead(auth_enabled=settings.AUTH_ENABLED, billing_enabled=settings.BILLING_ENABLED)
