import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, model_validator

class RunCreate(BaseModel):
    """Request to run a pipeline spec; retries with the same `idempotency_key` return the same run."""
    spec: dict[str, Any]
    idempotency_key: str = Field(min_length=1, max_length=200)

class RunNodeRead(BaseModel):
    """Node summary (id, type, name) shown alongside a run."""
    id: str
    type: str
    name: str

def _run_nodes(spec: Any) -> list[dict[str, str]]:
    """Extract node summaries from a run spec, tolerating malformed specs.

    Args:
        spec (Any): Run spec, normally a dict with a `nodes` list.
    Returns:
        list[dict[str, str]]: `{id, type, name}` for each node that has a string id; empty if none.
    """
    nodes = spec.get("nodes") if isinstance(spec, dict) else None
    if not isinstance(nodes, list):
        return []
    return [
        {"id": node["id"], "type": str(node.get("type") or ""), "name": str(node.get("name") or "")}
        for node in nodes
        if isinstance(node, dict) and isinstance(node.get("id"), str)
    ]

class RunRead(BaseModel):
    """Run as returned by the API, including queue position (when queued) and node summaries."""
    model_config = {"from_attributes": True}

    id: uuid.UUID
    workspace_id: uuid.UUID
    kind: str
    status: str
    execution_id: str | None
    attempt: int
    cancelled_at: datetime | None
    created_at: datetime
    updated_at: datetime
    queue_position: int | None = None
    running_count: int | None = None
    nodes: list[RunNodeRead] = []

    @model_validator(mode="wrap")
    @classmethod
    def _with_nodes(cls, data: Any, handler):
        """Fill `nodes` from the run's spec so clients need not fetch the full spec.

        Args:
            data (Any): ORM `Run` or dict being validated.
            handler (Callable): Pydantic's inner validator.
        Returns:
            RunRead: Validated model with `nodes` populated when it was empty.
        """
        model = handler(data)
        if not model.nodes:
            spec = data.get("spec") if isinstance(data, dict) else getattr(data, "spec", None)
            model.nodes = [RunNodeRead(**node) for node in _run_nodes(spec)]
        return model

class RunEventRead(BaseModel):
    """One persisted progress event of a run attempt."""
    model_config = {"from_attributes": True}

    attempt: int
    seq: int
    event: str
    data: dict[str, Any] | None
    ts: datetime

class ValidateRequest(BaseModel):
    """Pipeline spec to validate or to infer schemas for."""
    spec: dict[str, Any]

class ColumnRead(BaseModel):
    """A column in an inferred schema: name, data type and group."""
    name: str
    dtype: str
    group: str

class NodeSchemaRead(BaseModel):
    """Inferred columns per input port and the output columns of a node."""
    inputs: dict[str, list[ColumnRead]] = {}
    output: list[ColumnRead] | None = None

class SchemaResponse(BaseModel):
    """Per-node schemas by node id, or an `error` message when inference failed."""
    nodes: dict[str, NodeSchemaRead] = {}
    error: str | None = None

class NodeErrorRead(BaseModel):
    """Validation error attached to a node (or to the spec when node fields are None)."""
    node_id: str | None = None
    node_type: str | None = None
    message: str

class ValidateResponse(BaseModel):
    """Validation verdict: `valid` plus the list of errors."""
    valid: bool
    errors: list[NodeErrorRead] = []