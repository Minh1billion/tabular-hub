import json
import time
import uuid

from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from tabular_manner.engine.bootstrap import Engine

from app.modules.auth.models import User
from app.modules.billing import service as billing_service
from app.core.engine import get_engine
from app.core.exceptions import AppError, NotFoundError
from app.core.queue import enqueue_run, request_cancel, subscribe_run_events
from app.core.database import get_db
from app.api.dependencies import get_current_user, resolve_workspace_access
from app.modules.run.policy import require_history_access, require_run_permission
from app.modules.run.spec import assert_web_supported_nodes, coerce_param_types, strip_bucket_params
from app.modules.run import service
from app.modules.run.schemas import RunCreate, RunEventRead, RunRead, SchemaResponse, ValidateRequest, ValidateResponse
from app.modules.workspace.models import Workspace

# The event stream re-checks access this often so a removed member stops receiving events.
ACCESS_RECHECK_SECONDS = 10

router = APIRouter(prefix="/workspaces/{workspace_id}/runs", tags=["runs"])

@router.post("", response_model=RunRead, status_code=status.HTTP_201_CREATED)
def create(
    payload: RunCreate,
    workspace: Workspace = Depends(require_run_permission),
    engine: Engine = Depends(get_engine),
    db: Session = Depends(get_db),
):
    """Start a pipeline run (HTTP 201); the spec is normalized and checked against web-supported nodes first.

    \f
    Args:
        payload (RunCreate): Pipeline spec and idempotency key.
        workspace (Workspace): Workspace the caller may run workflows in.
        engine (Engine): Running engine (used for the node registry).
        db (Session): DB session.
    Returns:
        RunRead: The new run, or the earlier one for a repeated idempotency key.
    """
    registry = engine.registry_provider.get(str(workspace.id))
    spec = coerce_param_types(strip_bucket_params(payload.spec), registry)
    assert_web_supported_nodes(spec, registry)
    billing_service.assert_owner_writable(db, workspace.owner_id)
    # Limits come from the workspace owner's plan, not the caller's.
    limits = billing_service.get_plan_limits(db, workspace.owner_id)
    run = service.create_run(
        db,
        workspace=workspace,
        spec=spec,
        idempotency_key=payload.idempotency_key,
        max_active=limits["max_active_runs"],
    )
    # A replayed idempotent request may return a run that is already past 'queued'; only enqueue fresh ones.
    if run.status == "queued":
        enqueue_run(str(run.id))
    return run

@router.post("/validate", response_model=ValidateResponse)
def validate(
    payload: ValidateRequest,
    workspace: Workspace = Depends(require_history_access),
    engine: Engine = Depends(get_engine),
):
    """Validate a pipeline spec without running it.

    \f
    Args:
        payload (ValidateRequest): Spec to check.
        workspace (Workspace): Workspace the caller can read.
        engine (Engine): Running engine.
    Returns:
        ValidateResponse: `valid` flag and per-node errors.
    """
    registry = engine.registry_provider.get(str(workspace.id))
    spec = coerce_param_types(strip_bucket_params(payload.spec), registry)
    assert_web_supported_nodes(spec, registry)
    result = None
    # The engine yields progress events; the last one carries the verdict.
    for event in engine.execution.validate(spec, bucket=str(workspace.id)):
        result = event
    if result["event"] == "failed":
        errors = result.get("errors")
        if errors is None:
            errors = [{"node_id": result.get("node_id"), "node_type": result.get("node_type"), "message": result["error"]}]
        return ValidateResponse(valid=False, errors=errors)
    return ValidateResponse(valid=True, errors=[])

@router.post("/schema", response_model=SchemaResponse)
def infer_schema(
    payload: ValidateRequest,
    workspace: Workspace = Depends(require_history_access),
    engine: Engine = Depends(get_engine),
):
    """Infer the column schema at every node of a spec.

    \f
    Args:
        payload (ValidateRequest): Spec to analyze.
        workspace (Workspace): Workspace the caller can read.
        engine (Engine): Running engine.
    Returns:
        SchemaResponse: Schemas by node id, or an `error`.
    """
    registry = engine.registry_provider.get(str(workspace.id))
    spec = coerce_param_types(strip_bucket_params(payload.spec), registry)
    assert_web_supported_nodes(spec, registry)
    result = None
    for event in engine.execution.infer_schemas(spec, bucket=str(workspace.id)):
        result = event
    if result["event"] == "failed":
        return SchemaResponse(error=result["error"])
    return SchemaResponse(nodes=result["data"]["nodes"])

@router.get("", response_model=list[RunRead])
def list_(
    status: str | None = Query(None),
    kind: str | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    workspace: Workspace = Depends(require_history_access),
    db: Session = Depends(get_db),
):
    """List runs of the workspace, newest first.

    \f
    Args:
        status (str | None): Filter by status.
        kind (str | None): Filter by kind (`pipeline`, `import`, `export`).
        limit (int): Page size (1-100).
        offset (int): Rows to skip.
        workspace (Workspace): Workspace the caller can read.
        db (Session): DB session.
    Returns:
        list[RunRead]: Runs, with queue info for queued ones.
    """
    runs = service.list_runs(db, workspace_id=workspace.id, status=status, kind=kind, limit=limit, offset=offset)
    service.annotate_queue_info(db, runs)
    return runs

@router.get("/{run_id}", response_model=RunRead)
def get(
    run_id: uuid.UUID,
    workspace: Workspace = Depends(require_history_access),
    db: Session = Depends(get_db),
):
    """Get one run.

    \f
    Args:
        run_id (uuid.UUID): Run id.
        workspace (Workspace): Workspace the caller can read.
        db (Session): DB session.
    Returns:
        RunRead: The run, with queue info if queued.
    Raises:
        NotFoundError: No such run in this workspace.
    """
    run = service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None:
        raise NotFoundError("Run not found")
    service.annotate_queue_info(db, [run])
    return run

@router.post("/{run_id}/cancel", response_model=RunRead)
def cancel(
    run_id: uuid.UUID,
    workspace: Workspace = Depends(require_run_permission),
    db: Session = Depends(get_db),
):
    """Request cancellation of a run.

    \f
    Args:
        run_id (uuid.UUID): Run id.
        workspace (Workspace): Workspace the caller may run workflows in.
        db (Session): DB session.
    Returns:
        RunRead: The run (`cancelled` if it was queued, `cancelling` if running).
    Raises:
        NotFoundError: No such run.
    """
    run = service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None:
        raise NotFoundError("Run not found")

    run = service.request_cancel_run(db, run=run)
    if run.status == "cancelling":
        request_cancel(str(run.id))
    return run

@router.get("/{run_id}/events/history", response_model=list[RunEventRead])
def event_history(
    run_id: uuid.UUID,
    workspace: Workspace = Depends(require_history_access),
    db: Session = Depends(get_db),
):
    """Get the persisted events of a run.

    \f
    Args:
        run_id (uuid.UUID): Run id.
        workspace (Workspace): Workspace the caller can read.
        db (Session): DB session.
    Returns:
        list[RunEventRead]: Events in order.
    """
    run = service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None:
        raise NotFoundError("Run not found")
    return service.list_run_events(db, run_id=run_id)

# Events after which a run emits nothing more.
TERMINAL_EVENTS = ("completed", "failed", "cancelled")

def _event_key(data: dict) -> str:
    """Build a comparable key for an event payload.

    Args:
        data (dict): Event payload.
    Returns:
        str: Key-sorted JSON, used to de-duplicate replayed vs live events.
    """
    return json.dumps(data, sort_keys=True, default=str)

@router.get("/{run_id}/events")
async def stream_events(
    run_id: uuid.UUID,
    request: Request,
    workspace: Workspace = Depends(require_history_access),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Stream a run's events as Server-Sent Events: history first, then live updates until it finishes.

    \f
    Args:
        run_id (uuid.UUID): Run id.
        request (Request): Used to detect client disconnects.
        workspace (Workspace): Workspace the caller can read.
        db (Session): DB session.
        current_user (User): Caller; access is re-checked while streaming.
    Returns:
        StreamingResponse: `text/event-stream` body.
    """
    run = service.get_run(db, workspace_id=workspace.id, run_id=run_id)
    if run is None:
        raise NotFoundError("Run not found")

    async def event_source():
        """Async generator producing the SSE frames (events, keep-alives); cleans up the subscription on exit."""
        pubsub = await subscribe_run_events(str(run_id))
        try:
            # End any open transaction before the long-lived stream starts.
            db.rollback()
            # Events come from DB history and from live pub/sub; this de-duplicates the overlap.
            seen: set[str] = set()
            finished = False
            for item in service.list_run_events(db, run_id=run_id):
                data = item.data or {"event": item.event, "ts": item.ts.isoformat()}
                seen.add(_event_key(data))
                yield f"data: {json.dumps(data, default=str)}\n\n"
                if item.event in TERMINAL_EVENTS:
                    finished = True
            if finished:
                return

            # Re-read the status in case the run finished between the history read and the subscription.
            db.refresh(run)
            if run.status in TERMINAL_EVENTS:
                yield f"data: {json.dumps({'event': run.status})}\n\n"
                return

            last_access_check = time.monotonic()
            while True:
                if await request.is_disconnected():
                    break
                if time.monotonic() - last_access_check >= ACCESS_RECHECK_SECONDS:
                    last_access_check = time.monotonic()
                    try:
                        resolve_workspace_access(db, workspace.id, current_user.id)
                    except AppError:
                        break
                message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=15)
                # SSE comment line that stops proxies from closing an idle connection.
                if message is None:
                    yield ": keep-alive\n\n"
                    continue
                payload = json.loads(message["data"])
                if _event_key(payload) in seen:
                    continue
                yield f"data: {message['data']}\n\n"
                if payload.get("event") in TERMINAL_EVENTS:
                    break
        finally:
            await pubsub.unsubscribe(f"run:{run_id}")
            await pubsub.aclose()

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        # X-Accel-Buffering disables nginx buffering so events reach the browser immediately.
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
