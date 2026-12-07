import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

class RunCreate(BaseModel):
    spec: dict[str, Any]
    idempotency_key: str = Field(min_length=1, max_length=200)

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