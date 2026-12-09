from fastapi import APIRouter
from pydantic import BaseModel

from app.config import settings

router = APIRouter(prefix="/features", tags=["features"])

class FeaturesRead(BaseModel):
    auth_enabled: bool

@router.get("", response_model=FeaturesRead)
def features():
    return FeaturesRead(auth_enabled=settings.AUTH_ENABLED)
