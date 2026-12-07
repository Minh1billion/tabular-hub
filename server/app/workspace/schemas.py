import uuid
from datetime import datetime
from typing import Any, Literal, Annotated

from pydantic import BaseModel, Field, StringConstraints

WorkspaceName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]

class WorkspaceCreate(BaseModel):
    name: WorkspaceName

class WorkspaceUpdate(BaseModel):
    name: WorkspaceName | None = None
    spec: dict[str, Any] | None = None
    base_version: int | None = Field(default=None, ge=0)

class WorkspaceOwner(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    display_name: str | None
    avatar_url: str | None = None

class WorkspaceRead(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    name: str
    owner_id: uuid.UUID
    role: str = "owner"
    spec: dict[str, Any] | None
    spec_version: int = 0
    created_at: datetime
    updated_at: datetime

class WorkspaceLastRun(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    kind: str
    status: str
    created_at: datetime

class WorkspaceListItem(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    name: str
    owner_id: uuid.UUID
    role: str = "owner"
    spec_version: int = 0
    created_at: datetime
    updated_at: datetime
    dataset_count: int = 0
    last_run: WorkspaceLastRun | None = None
    owner: WorkspaceOwner | None = None

AssignableRole = Literal["member", "viewer"]

class MemberInvite(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    role: AssignableRole = "member"

class MemberRoleUpdate(BaseModel):
    role: AssignableRole

class UserSearchItem(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    display_name: str | None
    avatar_url: str | None

class MemberRead(BaseModel):
    user_id: uuid.UUID
    email: str
    display_name: str | None
    avatar_url: str | None
    role: str
    joined_at: datetime | None = None

class InvitationRead(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    role: str = "member"
    status: str
    expires_at: datetime
    created_at: datetime

class WorkspaceMembersRead(BaseModel):
    owner: MemberRead
    members: list[MemberRead]
    invitations: list[InvitationRead]

class InviteResult(BaseModel):
    member: MemberRead | None = None
    invitation: InvitationRead | None = None
    email_sent: bool
    invite_url: str