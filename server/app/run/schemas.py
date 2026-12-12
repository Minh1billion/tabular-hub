import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, model_validator

class RunCreate(BaseModel):
    spec: dict[str, Any]
    idempotency_key: str = Field(min_length=1, max_length=200)

class RunNodeRead(BaseModel):
    id: str
    type: str
    name: str

def _run_nodes(spec: Any) -> list[dict[str, str]]:
    nodes = spec.get("nodes") if isinstance(spec, dict) else None
    if not isinstance(nodes, list):
        return []
    return [
        {"id": node["id"], "type": str(node.get("type") or ""), "name": str(node.get("name") or "")}
        for node in nodes
        if isinstance(node, dict) and isinstance(node.get("id"), str)
    ]

class RunRead(BaseModel):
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
        model = handler(data)
        if not model.nodes:
            spec = data.get("spec") if isinstance(data, dict) else getattr(data, "spec", None)
            model.nodes = [RunNodeRead(**node) for node in _run_nodes(spec)]
        return model

class RunEventRead(BaseModel):
    model_config = {"from_attributes": True}

    attempt: int
    seq: int
    event: str
    data: dict[str, Any] | None
    ts: datetime

class ValidateRequest(BaseModel):
    spec: dict[str, Any]

class ColumnRead(BaseModel):
    name: str
    dtype: str
    group: str

class NodeSchemaRead(BaseModel):
    inputs: dict[str, list[ColumnRead]] = {}
    output: list[ColumnRead] | None = None

class SchemaResponse(BaseModel):
    nodes: dict[str, NodeSchemaRead] = {}
    error: str | None = None

class NodeErrorRead(BaseModel):
    node_id: str | None = None
    node_type: str | None = None
    message: str

class ValidateResponse(BaseModel):
    valid: bool
    errors: list[NodeErrorRead] = []