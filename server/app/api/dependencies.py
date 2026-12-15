import uuid
from dataclasses import dataclass

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import ForbiddenError, NotFoundError, UnauthorizedError
from app.core.security import decode_token_claims
from app.modules.auth.models import User
from app.modules.auth.service import get_or_create_local_user, is_token_revoked
from app.modules.workspace.models import ROLE_MEMBER, ROLE_OWNER, Workspace, WorkspaceMember

def _extract_token(request: Request) -> str | None:
    """Read the access token from the request.

    Args:
        request (Request): Incoming request.
    Returns:
        str | None: `access_token` cookie if present, else the Bearer token; None if neither.
    """
    if cookie_token := request.cookies.get("access_token"):
        return cookie_token
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """FastAPI dependency that authenticates the caller.

    Args:
        request (Request): Incoming request carrying the token.
        db (Session): Request-scoped DB session.
    Returns:
        User: The signed-in user; the shared local user when `AUTH_ENABLED` is false.
    Raises:
        UnauthorizedError: Token missing, invalid, expired, revoked, or user not found.
    """
    if not settings.AUTH_ENABLED:
        return get_or_create_local_user(db)

    token = _extract_token(request)
    if not token:
        raise UnauthorizedError("Not authenticated")

    claims = decode_token_claims(token)
    user_id = claims.get("sub") if claims else None
    if not user_id:
        raise UnauthorizedError("Invalid or expired token")
    # Logout denylists the token id, so a valid signature alone is not enough.
    if (jti := claims.get("jti")) and is_token_revoked(db, jti):
        raise UnauthorizedError("Session has been signed out")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise UnauthorizedError("User not found")

    return user

@dataclass(frozen=True)
class WorkspaceAccess:
    """Result of an access check: the workspace and the caller's role in it."""
    workspace: Workspace
    role: str

    @property
    def is_owner(self) -> bool:
        """Whether the caller owns the workspace.

        Returns:
            bool: True for the owner role.
        """
        return self.role == ROLE_OWNER

    @property
    def can_edit(self) -> bool:
        """Whether the caller may modify the workspace.

        Returns:
            bool: True for owner and member roles; False for view-only roles.
        """
        return self.role in (ROLE_OWNER, ROLE_MEMBER)

def resolve_workspace_access(db: Session, workspace_id: uuid.UUID, user_id: uuid.UUID) -> WorkspaceAccess:
    """Work out the caller's role in a workspace.

    Args:
        db (Session): DB session.
        workspace_id (uuid.UUID): Workspace to access.
        user_id (uuid.UUID): Caller's user id.
    Returns:
        WorkspaceAccess: Workspace plus role (owner or the member's assigned role).
    Raises:
        NotFoundError: Workspace does not exist or was deleted.
        ForbiddenError: Caller is neither the owner nor a member.
    """
    workspace = (
        db.query(Workspace)
        # Soft-deleted workspaces are treated as not found.
        .filter(Workspace.id == workspace_id, Workspace.deleted_at.is_(None))
        .first()
    )
    if not workspace:
        raise NotFoundError("Workspace not found")
    if workspace.owner_id == user_id:
        return WorkspaceAccess(workspace=workspace, role=ROLE_OWNER)

    member = (
        db.query(WorkspaceMember.role)
        .filter(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id)
        .first()
    )
    if member is None:
        raise ForbiddenError("Not allowed to access this workspace")
    return WorkspaceAccess(workspace=workspace, role=member[0])

def get_workspace_access(
    workspace_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> WorkspaceAccess:
    """Dependency: access check for the `workspace_id` path parameter.

    Args:
        workspace_id (uuid.UUID): Workspace id from the URL.
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        WorkspaceAccess: Access result for the caller.
    """
    return resolve_workspace_access(db, workspace_id, current_user.id)

def get_accessible_workspace(access: WorkspaceAccess = Depends(get_workspace_access)) -> Workspace:
    """Dependency: the workspace, for any role (including view-only).

    Args:
        access (WorkspaceAccess): Access result from `get_workspace_access`.
    Returns:
        Workspace: The accessible workspace.
    """
    return access.workspace

def get_editable_workspace(access: WorkspaceAccess = Depends(get_workspace_access)) -> Workspace:
    """Dependency: the workspace, only if the caller can edit it.

    Args:
        access (WorkspaceAccess): Access result from `get_workspace_access`.
    Returns:
        Workspace: The workspace.
    Raises:
        ForbiddenError: Caller has view-only access.
    """
    if not access.can_edit:
        raise ForbiddenError("You have view-only access to this workspace")
    return access.workspace

def get_owner_workspace(access: WorkspaceAccess = Depends(get_workspace_access)) -> Workspace:
    """Dependency: the workspace, only if the caller owns it.

    Args:
        access (WorkspaceAccess): Access result from `get_workspace_access`.
    Returns:
        Workspace: The workspace.
    Raises:
        ForbiddenError: Caller is not the owner.
    """
    if not access.is_owner:
        raise ForbiddenError("Only the workspace owner can do this")
    return access.workspace
