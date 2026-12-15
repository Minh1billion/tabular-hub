from typing import Any

from pydantic import BaseModel, Field

class NodeDescriptor(BaseModel):
    """One node type as shown in the palette: parameters, output ports and fan-in behavior."""
    type: str
    required: dict[str, str]
    optional: dict[str, str]
    param_meta: dict[str, dict[str, Any]] = {}
    ports_out: list[str]
    fan_in: bool
    in_ports: list[str] | None
    listed: bool = True

class NodeLibraryOut(BaseModel):
    """Node types available in a workspace: engine built-ins and workspace-defined custom nodes."""
    builtin: list[NodeDescriptor]
    custom: list[NodeDescriptor]

class RegisterNodeRequest(BaseModel):
    """Request to register a custom transform node from an expression."""
    name: str = Field(min_length=1, max_length=100)
    expression: str = Field(min_length=1)
    description: str = ""