import logging
import uuid

from fastapi import APIRouter, Depends, Query, status
from fastapi.concurrency import run_in_threadpool
from redis.exceptions import RedisError
from sqlalchemy.orm import Session
from tabular_manner.engine.bootstrap import Engine

from app.api.dependencies import WorkspaceAccess, get_current_user, get_owner_workspace, get_workspace_access
from app.core.database import get_db
from app.core.engine import get_engine
from app.core.exceptions import ForbiddenError, ServiceUnavailableError
from app.modules.auth.models import User
from app.modules.billing import service as billing_service
from app.modules.collab import store as collab_store
from app.modules.collab.hub import hub
from app.modules.workspace import members, service
from app.modules.workspace.models import Workspace
from app.modules.workspace.schemas import (
    InviteResult,
    MemberInvite,
    MemberRead,
    MemberRoleUpdate,
    UserSearchItem,
    WorkspaceCreate,
    WorkspaceListItem,
    WorkspaceMembersRead,
    WorkspaceRead,
    WorkspaceUpdate,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/workspaces", tags=["workspaces"])

@router.post("", response_model=WorkspaceRead, status_code=status.HTTP_201_CREATED)
def create(
    payload: WorkspaceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a workspace owned by the caller (HTTP 201).

    \f
    Args:
        payload (WorkspaceCreate): Workspace name.
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        WorkspaceRead: The new workspace.
    """
    return service.create_workspace(db, owner_id=current_user.id, name=payload.name)

@router.get("", response_model=list[WorkspaceListItem])
def list_all(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List workspaces the caller owns or belongs to.

    \f
    Args:
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        list[WorkspaceListItem]: Workspace summaries.
    """
    return service.list_workspaces(db, user_id=current_user.id)

@router.get("/{workspace_id}", response_model=WorkspaceRead)
def get(
    access: WorkspaceAccess = Depends(get_workspace_access),
    db: Session = Depends(get_db),
):
    """Open a workspace.

    \f
    Args:
        access (WorkspaceAccess): Caller's access to the workspace.
        db (Session): DB session.
    Returns:
        WorkspaceRead: Workspace with its spec and the caller's role.
    """
    workspace = access.workspace
    # Only the owner's visits count as activity (throttled in touch_workspace).
    if access.is_owner:
        workspace = service.touch_workspace(db, workspace)
    return service.to_read(workspace, access.role)

@router.patch("/{workspace_id}", response_model=WorkspaceRead)
async def update(
    payload: WorkspaceUpdate,
    access: WorkspaceAccess = Depends(get_workspace_access),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Rename a workspace (owner only) and/or save its spec (owner or member), then notify collaborators.

    \f
    Args:
        payload (WorkspaceUpdate): New name and/or spec with the `base_version` it was based on.
        access (WorkspaceAccess): Caller's access to the workspace.
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        WorkspaceRead: Updated workspace.
    Raises:
        ForbiddenError: View-only caller, or a non-owner trying to rename.
        ServiceUnavailableError: Lock state is unavailable (Redis down).
    """
    if not access.can_edit:
        raise ForbiddenError("You have view-only access to this workspace")
    if payload.name is not None and not access.is_owner:
        raise ForbiddenError("Only the workspace owner can rename this workspace")

    workspace_id = access.workspace.id
    actor_id = current_user.id
    locks: dict[tuple[str, str], str] = {}
    if payload.spec is not None:
        try:
            # Read the locks first so the save can refuse edits to elements others are working on.
            locks = await collab_store.locks_by_element(workspace_id)
        except RedisError as exc:
            raise ServiceUnavailableError("Collaboration service unavailable, try again shortly") from exc

    def save():
        """Blocking part of the update: over-quota check, then the versioned save; runs in a worker thread."""
        billing_service.assert_owner_writable(db, access.workspace.owner_id)
        workspace = service.update_workspace(
            db,
            workspace=access.workspace,
            name=payload.name,
            spec=payload.spec,
            base_version=payload.base_version,
            locks=locks,
            actor_id=actor_id,
        )
        return service.to_read(workspace, access.role)

    # SQLAlchemy calls block, so they run off the event loop.
    result = await run_in_threadpool(save)

    if payload.spec is not None:
        try:
            # The save is already committed, so a Redis failure here is only logged; collaborators catch up through the
            # periodic sync.
            await hub.publish_spec_updated(
                workspace_id, version=result.spec_version, spec=result.spec, actor_id=str(actor_id)
            )
        except RedisError:
            logger.exception("Failed to publish spec update for workspace %s", workspace_id)
    return result

@router.delete("/{workspace_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
    engine: Engine = Depends(get_engine),
):
    """Delete a workspace and its data (owner only).

    \f
    Args:
        workspace (Workspace): Workspace owned by the caller.
        db (Session): DB session.
        engine (Engine): Running engine.
    """
    service.delete_workspace(db, workspace=workspace, engine=engine)

@router.get("/{workspace_id}/members", response_model=WorkspaceMembersRead)
def list_members(
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    """List members and open invitations (owner only).

    \f
    Args:
        workspace (Workspace): Workspace owned by the caller.
        db (Session): DB session.
    Returns:
        WorkspaceMembersRead: Owner, members, invitations.
    """
    return members.list_members(db, workspace=workspace)

@router.get("/{workspace_id}/members/search", response_model=list[UserSearchItem])
def search_users(
    q: str = Query("", max_length=254),
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    """Search users to invite (owner only).

    \f
    Args:
        q (str): Search text (email or name).
        workspace (Workspace): Workspace owned by the caller.
        db (Session): DB session.
    Returns:
        list[UserSearchItem]: Up to a few matching users.
    """
    return members.search_users(db, workspace=workspace, query=q)

@router.post("/{workspace_id}/members", response_model=InviteResult, status_code=status.HTTP_201_CREATED)
def invite_member(
    payload: MemberInvite,
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Invite someone to the workspace (owner only, HTTP 201).

    \f
    Args:
        payload (MemberInvite): Email and role.
        workspace (Workspace): Workspace owned by the caller.
        db (Session): DB session.
        current_user (User): Owner sending the invite.
    Returns:
        InviteResult: Added member or pending invitation.
    """
    return members.invite_member(db, workspace=workspace, inviter=current_user, email=payload.email, role=payload.role)

@router.patch("/{workspace_id}/members/{user_id}", response_model=MemberRead)
def update_member_role(
    user_id: uuid.UUID,
    payload: MemberRoleUpdate,
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    """Change a member's role (owner only).

    \f
    Args:
        user_id (uuid.UUID): Member to change.
        payload (MemberRoleUpdate): New role.
        workspace (Workspace): Workspace owned by the caller.
        db (Session): DB session.
    Returns:
        MemberRead: Updated member.
    """
    return members.update_member_role(db, workspace=workspace, user_id=user_id, role=payload.role)

@router.delete("/{workspace_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    user_id: uuid.UUID,
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    """Remove a member and disconnect them from the live session (owner only).

    \f
    Args:
        user_id (uuid.UUID): Member to remove.
        workspace (Workspace): Workspace owned by the caller.
        db (Session): DB session.
    """
    workspace_id = workspace.id
    # Remove from the DB first, then evict live connections so a failed broadcast cannot leave access in place.
    await run_in_threadpool(members.remove_member, db, workspace=workspace, user_id=user_id)
    try:
        await hub.evict_member(workspace_id, user_id)
    except RedisError:
        logger.exception("Failed to evict member %s from workspace %s", user_id, workspace_id)

@router.delete("/{workspace_id}/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invitation(
    invitation_id: uuid.UUID,
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    """Cancel an invitation (owner only).

    \f
    Args:
        invitation_id (uuid.UUID): Invitation to cancel.
        workspace (Workspace): Workspace owned by the caller.
        db (Session): DB session.
    """
    members.revoke_invitation(db, workspace=workspace, invitation_id=invitation_id)
