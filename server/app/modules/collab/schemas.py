from typing import Literal

from pydantic import BaseModel, Field

LockKind = Literal["node", "edge"]

class LockTarget(BaseModel):
    """Identifies a lockable canvas element: a node or an edge, by id."""
    kind: LockKind
    id: str = Field(min_length=1, max_length=400)

class LockRenew(BaseModel):
    """Lock renewal request; `items` omitted means renew every lock the connection holds."""
    items: list[LockTarget] | None = Field(default=None, max_length=200)

class PresenceUser(BaseModel):
    """User info shown in the presence (who is online) list."""
    id: str
    email: str
    display_name: str | None = None
    avatar_url: str | None = None
