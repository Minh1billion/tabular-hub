import uuid

from pydantic import BaseModel

class UserRead(BaseModel):
    """Public user profile returned to the client."""
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    display_name: str | None
    avatar_url: str | None
