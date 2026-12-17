import uuid
from datetime import datetime
from typing import Any, Literal, Annotated

from pydantic import BaseModel, Field, StringConstraints

WorkspaceName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]

class WorkspaceCreate(BaseModel):
    """Request to create a workspace."""
    name: WorkspaceName

class WorkspaceUpdate(BaseModel):
    """Partial update; saving `spec` requires `base_version` (the version the client loaded) for conflict detection."""
    name: WorkspaceName | None = None
    spec: dict[str, Any] | None = None
    base_version: int | None = Field(default=None, ge=0)

class WorkspaceOwner(BaseModel):
    """Public info about a workspace's owner."""
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    display_name: str | None
    avatar_url: str | None = None

class WorkspaceRead(BaseModel):
    """Full workspace including its pipeline spec and the caller's role."""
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
    """Summary of a workspace's most recent pipeline run."""
    model_config = {"from_attributes": True}

    id: uuid.UUID
    kind: str
    status: str
    created_at: datetime

class WorkspaceListItem(BaseModel):
    """Workspace summary for the list page: no spec, plus dataset count, last pipeline run and owner."""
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
    """Invite request: target email and the role to grant."""
    email: str = Field(min_length=3, max_length=254)
    role: AssignableRole = "member"

class MemberRoleUpdate(BaseModel):
    """New role for an existing member."""
    role: AssignableRole

class UserSearchItem(BaseModel):
    """A user suggestion shown when searching for someone to invite."""
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    display_name: str | None
    avatar_url: str | None

class MemberRead(BaseModel):
    """A person in a workspace with their role; `joined_at` is when they were added."""
    user_id: uuid.UUID
    email: str
    display_name: str | None
    avatar_url: str | None
    role: str
    joined_at: datetime | None = None

class InvitationRead(BaseModel):
    """A pending or expired invitation."""
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    role: str = "member"
    status: str
    expires_at: datetime
    created_at: datetime

class WorkspaceMembersRead(BaseModel):
    """Owner, members and pending/expired invitations of a workspace."""
    owner: MemberRead
    members: list[MemberRead]
    invitations: list[InvitationRead]

class InviteResult(BaseModel):
    """Outcome of an invite: `member` (existing user added at once) or `invitation` (email without an account).

    Also tells whether the email was sent and gives the workspace link to share.
    """
    member: MemberRead | None = None
    invitation: InvitationRead | None = None
    email_sent: bool
    invite_url: str