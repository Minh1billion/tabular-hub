from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from tabular_manner.engine.bootstrap import Engine

from app.modules.billing import service as billing_service
from app.core.engine import get_engine
from app.core.database import get_db
from app.api.dependencies import get_accessible_workspace, get_editable_workspace
from app.modules.nodes import service
from app.modules.nodes.schemas import NodeLibraryOut, RegisterNodeRequest
from app.modules.workspace.models import Workspace

router = APIRouter(prefix="/workspaces/{workspace_id}/nodes", tags=["nodes"])

@router.get("", response_model=NodeLibraryOut)
def list_nodes(workspace: Workspace = Depends(get_accessible_workspace), engine: Engine = Depends(get_engine)):
    """List the node types available in the workspace (built-in and custom).

    \f
    Args:
        workspace (Workspace): Workspace the caller can access.
        engine (Engine): Running engine.
    Returns:
        NodeLibraryOut: Node descriptors for the palette.
    """
    return service.list_nodes(engine, bucket=str(workspace.id))

@router.post("", status_code=status.HTTP_201_CREATED)
def register_node(
    payload: RegisterNodeRequest,
    workspace: Workspace = Depends(get_editable_workspace),
    engine: Engine = Depends(get_engine),
    db: Session = Depends(get_db),
):
    """Create a custom transform node in the workspace.

    \f
    Args:
        payload (RegisterNodeRequest): Node name, expression and description.
        workspace (Workspace): Workspace the caller can edit.
        engine (Engine): Running engine.
        db (Session): DB session (used for the over-quota check).
    Returns:
        dict: Descriptor of the new node (HTTP 201).
    """
    billing_service.assert_owner_writable(db, workspace.owner_id)
    return service.register_node(engine, str(workspace.id), payload.name, payload.expression, payload.description)

@router.delete("/{name}", status_code=status.HTTP_204_NO_CONTENT)
def unregister_node(
    name: str,
    workspace: Workspace = Depends(get_editable_workspace),
    engine: Engine = Depends(get_engine),
):
    """Delete a custom node.

    \f
    Args:
        name (str): Node name from the URL.
        workspace (Workspace): Workspace the caller can edit.
        engine (Engine): Running engine.
    """
    service.unregister_node(engine, str(workspace.id), name)
