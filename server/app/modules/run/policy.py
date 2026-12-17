from fastapi import Depends

from app.api.dependencies import WorkspaceAccess, get_workspace_access
from app.core.exceptions import ForbiddenError
from app.modules.workspace.models import ROLE_MEMBER, ROLE_OWNER, ROLE_VIEWER, Workspace

RUN_ROLES = frozenset({ROLE_OWNER, ROLE_MEMBER})
HISTORY_ROLES = frozenset({ROLE_OWNER, ROLE_MEMBER, ROLE_VIEWER})

def can_run_workflow(access: WorkspaceAccess) -> bool:
    """Check permission to start or cancel runs.

    Args:
        access (WorkspaceAccess): Caller's access to the workspace.
    Returns:
        bool: True for owner and member roles.
    """
    return access.role in RUN_ROLES

def can_view_run_history(access: WorkspaceAccess) -> bool:
    """Check permission to see runs, events, validation and schemas.

    Args:
        access (WorkspaceAccess): Caller's access to the workspace.
    Returns:
        bool: True for owner, member and viewer roles.
    """
    return access.role in HISTORY_ROLES

def require_run_permission(access: WorkspaceAccess = Depends(get_workspace_access)) -> Workspace:
    """Dependency: workspace the caller may run workflows in.

    Args:
        access (WorkspaceAccess): Caller's access to the workspace.
    Returns:
        Workspace: The workspace.
    Raises:
        ForbiddenError: Caller cannot run workflows here.
    """
    if not can_run_workflow(access):
        raise ForbiddenError("Not allowed to run workflows in this workspace")
    return access.workspace

def require_history_access(access: WorkspaceAccess = Depends(get_workspace_access)) -> Workspace:
    """Dependency: workspace whose run history the caller may read.

    Args:
        access (WorkspaceAccess): Caller's access to the workspace.
    Returns:
        Workspace: The workspace.
    Raises:
        ForbiddenError: Caller cannot view run history here.
    """
    if not can_view_run_history(access):
        raise ForbiddenError("Not allowed to view run history in this workspace")
    return access.workspace
