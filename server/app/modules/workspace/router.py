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
    return service.create_workspace(db, owner_id=current_user.id, name=payload.name)

@router.get("", response_model=list[WorkspaceListItem])
def list_all(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return service.list_workspaces(db, user_id=current_user.id)

@router.get("/{workspace_id}", response_model=WorkspaceRead)
def get(
    access: WorkspaceAccess = Depends(get_workspace_access),
    db: Session = Depends(get_db),
):
    workspace = access.workspace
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
    if not access.can_edit:
        raise ForbiddenError("You have view-only access to this workspace")
    if payload.name is not None and not access.is_owner:
        raise ForbiddenError("Only the workspace owner can rename this workspace")

    workspace_id = access.workspace.id
    actor_id = current_user.id
    locks: dict[tuple[str, str], str] = {}
    if payload.spec is not None:
        try:
            locks = await collab_store.locks_by_element(workspace_id)
        except RedisError as exc:
            raise ServiceUnavailableError("Collaboration service unavailable, try again shortly") from exc

    def save():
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

    result = await run_in_threadpool(save)

    if payload.spec is not None:
        try:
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
    service.delete_workspace(db, workspace=workspace, engine=engine)

@router.get("/{workspace_id}/members", response_model=WorkspaceMembersRead)
def list_members(
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    return members.list_members(db, workspace=workspace)

@router.get("/{workspace_id}/members/search", response_model=list[UserSearchItem])
def search_users(
    q: str = Query("", max_length=254),
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    return members.search_users(db, workspace=workspace, query=q)

@router.post("/{workspace_id}/members", response_model=InviteResult, status_code=status.HTTP_201_CREATED)
def invite_member(
    payload: MemberInvite,
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return members.invite_member(db, workspace=workspace, inviter=current_user, email=payload.email, role=payload.role)

@router.patch("/{workspace_id}/members/{user_id}", response_model=MemberRead)
def update_member_role(
    user_id: uuid.UUID,
    payload: MemberRoleUpdate,
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    return members.update_member_role(db, workspace=workspace, user_id=user_id, role=payload.role)

@router.delete("/{workspace_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    user_id: uuid.UUID,
    workspace: Workspace = Depends(get_owner_workspace),
    db: Session = Depends(get_db),
):
    workspace_id = workspace.id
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
    members.revoke_invitation(db, workspace=workspace, invitation_id=invitation_id)
