import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, defer, joinedload
from tabular_manner.engine.bootstrap import Engine

from app.modules.billing import service as billing_service
from app.core.config import settings
from app.core.engine import drain_events
from app.core.exceptions import (
    AppError,
    ElementLockedError,
    SpecConflictError,
    WorkspaceLimitExceededError,
)
from app.modules.resources.models import ResourceUsage
from app.modules.run.models import Run
from app.modules.workspace import spec as spec_utils
from app.modules.workspace.models import (
    ROLE_MEMBER,
    ROLE_OWNER,
    Workspace,
    WorkspaceInvitation,
    WorkspaceMember,
)
from app.modules.workspace.schemas import (
    WorkspaceLastRun,
    WorkspaceListItem,
    WorkspaceRead,
)
from app.modules.workspace.utils import aware, utcnow


def to_read(workspace: Workspace, role: str) -> WorkspaceRead:
    """Serialize a workspace for a given caller.

    Args:
        workspace (Workspace): ORM workspace.
        role (str): Caller's role (`owner`, `member`, `viewer`).
    Returns:
        WorkspaceRead: Workspace data with `role` set.
    """
    return WorkspaceRead.model_validate(workspace).model_copy(update={"role": role})

def create_workspace(db: Session, *, owner_id: uuid.UUID, name: str) -> WorkspaceRead:
    # Locks the owner's subscription row so two concurrent creates cannot both slip under the limit.
    """Create a workspace, enforcing the owner's plan limit.

    Args:
        db (Session): DB session.
        owner_id (uuid.UUID): User who will own it.
        name (str): Workspace name.
    Returns:
        WorkspaceRead: The new workspace (role `owner`).
    Raises:
        WorkspaceLimitExceededError: Owner already has the maximum for their plan.
    """
    subscription = billing_service.lock_subscription(db, owner_id)
    limits = billing_service.effective_limits(subscription)
    workspace_count = billing_service.count_owned_workspaces(db, owner_id)
    if workspace_count >= limits["max_workspaces"]:
        db.commit()
        # The commit above only releases the subscription row lock.
        raise WorkspaceLimitExceededError(f"Workspace limit reached ({limits['max_workspaces']})")

    workspace = Workspace(name=name, owner_id=owner_id)
    db.add(workspace)
    db.commit()
    db.refresh(workspace)
    return to_read(workspace, ROLE_OWNER)

def list_workspaces(db: Session, *, user_id: uuid.UUID) -> list[WorkspaceListItem]:
    # Workspaces shared with the user through a membership row.
    """List workspaces the user owns or was added to, most recently active first.

    Args:
        db (Session): DB session.
        user_id (uuid.UUID): Caller.
    Returns:
        list[WorkspaceListItem]: Summaries with role, dataset count, last pipeline run and owner (no specs).
    """
    shared_ids = select(WorkspaceMember.workspace_id).where(WorkspaceMember.user_id == user_id)
    workspaces = (
        db.query(Workspace)
        .options(defer(Workspace.spec), joinedload(Workspace.owner))
        .filter(
            Workspace.deleted_at.is_(None),
            or_(Workspace.owner_id == user_id, Workspace.id.in_(shared_ids)),
        )
        .order_by(Workspace.updated_at.desc(), Workspace.created_at.desc())
        .all()
    )
    if not workspaces:
        return []

    workspace_ids = [workspace.id for workspace in workspaces]

    member_roles = dict(
        db.query(WorkspaceMember.workspace_id, WorkspaceMember.role)
        .filter(WorkspaceMember.user_id == user_id, WorkspaceMember.workspace_id.in_(workspace_ids))
        .all()
    )

    dataset_counts = dict(
        db.query(ResourceUsage.workspace_id, func.count(ResourceUsage.id))
        .filter(ResourceUsage.workspace_id.in_(workspace_ids))
        .group_by(ResourceUsage.workspace_id)
        .all()
    )

    # Correlated subquery picks each workspace's latest pipeline run; only those rows are loaded below (no N+1).
    last_run_id = (
        select(Run.id)
        .where(Run.workspace_id == Workspace.id, Run.kind == "pipeline")
        .order_by(Run.created_at.desc(), Run.id.desc())
        .limit(1)
        .correlate(Workspace)
        .scalar_subquery()
    )
    pairs = db.query(Workspace.id, last_run_id).filter(Workspace.id.in_(workspace_ids)).all()
    run_ids = [run_id for _, run_id in pairs if run_id is not None]
    runs_by_id = (
        {r.id: r for r in db.query(Run.id, Run.kind, Run.status, Run.created_at).filter(Run.id.in_(run_ids)).all()}
        if run_ids
        else {}
    )
    last_runs = {workspace_id: runs_by_id[run_id] for workspace_id, run_id in pairs if run_id in runs_by_id}

    return [
        WorkspaceListItem.model_validate(workspace).model_copy(
            update={
                "role": ROLE_OWNER if workspace.owner_id == user_id else member_roles.get(workspace.id, ROLE_MEMBER),
                "dataset_count": dataset_counts.get(workspace.id, 0),
                "last_run": WorkspaceLastRun.model_validate(last_runs[workspace.id]) if workspace.id in last_runs else None,
            }
        )
        for workspace in workspaces
    ]

def touch_workspace(db: Session, workspace: Workspace) -> Workspace:
    """Bump `updated_at`, at most once per `WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS`.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace being opened.
    Returns:
        Workspace: Refreshed workspace if it was touched, otherwise unchanged.
    """
    interval = settings.WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS
    now = utcnow()
    conditions = [Workspace.id == workspace.id]
    if interval > 0:
        if workspace.updated_at is not None and now - aware(workspace.updated_at) < timedelta(seconds=interval):
            return workspace
        # Re-checked in SQL so concurrent requests do not each write.
        conditions.append(Workspace.updated_at < now - timedelta(seconds=interval))
    touched = db.query(Workspace).filter(*conditions).update({"updated_at": now}, synchronize_session=False)
    if touched == 0:
        return workspace
    db.commit()
    db.refresh(workspace)
    return workspace

def _spec_conflict(workspace: Workspace) -> SpecConflictError:
    """Build the error for a stale spec save.

    Args:
        workspace (Workspace): Workspace with its latest saved state.
    Returns:
        SpecConflictError: Carries the current `version` and `spec` so the client can reload.
    """
    return SpecConflictError(
        "The workspace was changed by someone else. Reload to get the latest version.",
        version=workspace.spec_version,
        spec=workspace.spec,
    )

def _assert_no_foreign_locks(
    workspace: Workspace,
    spec: dict[str, Any],
    locks: dict[tuple[str, str], str],
    actor_id: uuid.UUID,
) -> None:
    """Reject a spec change that touches elements locked by someone else.

    Args:
        workspace (Workspace): Workspace with the saved spec.
        spec (dict[str, Any]): Spec being saved.
        locks (dict[tuple[str, str], str]): `(kind, id)` -> id of the user holding the lock.
        actor_id (uuid.UUID): User saving.
    Raises:
        ElementLockedError: Lists the blocked elements and their holders.
    """
    actor = str(actor_id)
    touched = spec_utils.touched_elements(workspace.spec, spec)
    blocked = sorted(
        (kind, element_id, locks[(kind, element_id)])
        for kind, element_id in touched
        if (kind, element_id) in locks and locks[(kind, element_id)] != actor
    )
    if blocked:
        raise ElementLockedError(
            "Some elements are being edited by other people",
            elements=[{"kind": kind, "id": element_id, "user_id": user_id} for kind, element_id, user_id in blocked],
        )

def update_workspace(
    db: Session,
    *,
    workspace: Workspace,
    name: str | None,
    spec: dict[str, Any] | None,
    base_version: int | None,
    locks: dict[tuple[str, str], str],
    actor_id: uuid.UUID,
) -> Workspace:
    """Rename a workspace and/or save its pipeline spec with optimistic locking.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace to update.
        name (str | None): New name, if renaming.
        spec (dict[str, Any] | None): New spec, if saving.
        base_version (int | None): Spec version the client edited; required when `spec` is given.
        locks (dict[tuple[str, str], str]): Current element locks `(kind, id)` -> holder user id.
        actor_id (uuid.UUID): User saving.
    Returns:
        Workspace: Updated workspace (`spec_version` incremented when the spec changed).
    Raises:
        AppError: Missing `base_version` or malformed spec.
        SpecConflictError: Someone saved a newer version first.
        ElementLockedError: The change touches elements locked by others.
    """
    values: dict[str, Any] = {"updated_at": utcnow()}
    if name is not None:
        values["name"] = name

    if spec is None:
        db.query(Workspace).filter(Workspace.id == workspace.id).update(values, synchronize_session=False)
        db.commit()
        db.refresh(workspace)
        return workspace

    if base_version is None:
        raise AppError("base_version is required when updating the spec")
    spec_utils.validate_structure(spec)
    db.refresh(workspace)
    if workspace.spec_version != base_version:
        raise _spec_conflict(workspace)
    _assert_no_foreign_locks(workspace, spec, locks, actor_id)

    values["spec"] = spec
    values["spec_version"] = base_version + 1
    updated = (
        db.query(Workspace)
        .filter(Workspace.id == workspace.id, Workspace.spec_version == base_version)
        .update(values, synchronize_session=False)
    )
    # No row matched: someone saved between our version check and this update.
    if updated == 0:
        db.rollback()
        db.refresh(workspace)
        raise _spec_conflict(workspace)
    db.commit()
    db.refresh(workspace)
    return workspace

def delete_workspace(db: Session, *, workspace: Workspace, engine: Engine) -> None:
    """Delete a workspace and everything stored for it.

    Args:
        db (Session): DB session.
        workspace (Workspace): Workspace to delete.
        engine (Engine): Engine holding its datasets and custom nodes.
    Raises:
        AppError: The engine failed to list or delete datasets or custom nodes (nothing is soft-deleted then).
    """
    bucket = str(workspace.id)

    resources = drain_events(engine.data_resource.list(bucket=bucket))
    if resources["event"] == "failed":
        raise AppError(f"Failed to list resources for workspace: {resources['error']}")
    for key in resources["data"]["keys"]:
        result = drain_events(engine.data_resource.delete(key, bucket=bucket))
        if result["event"] == "failed":
            raise AppError(f"Failed to delete resource '{key}': {result['error']}")

    nodes = drain_events(engine.node_library.list_nodes(bucket=bucket))
    if nodes["event"] == "failed":
        raise AppError(f"Failed to list custom nodes for workspace: {nodes['error']}")
    for definition in nodes["data"]["custom"]:
        result = drain_events(engine.node_library.unregister_node(definition["name"], bucket=bucket))
        if result["event"] == "failed":
            raise AppError(f"Failed to remove custom node '{definition['name']}': {result['error']}")

    db.query(ResourceUsage).filter(ResourceUsage.workspace_id == workspace.id).delete()
    db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == workspace.id).delete()
    db.query(WorkspaceInvitation).filter(WorkspaceInvitation.workspace_id == workspace.id).delete()
    # Soft delete: the row stays (runs reference it) but disappears from every query.
    workspace.deleted_at = utcnow()
    db.commit()
