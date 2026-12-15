from fastapi import HTTPException

from tabular_manner.engine.bootstrap import Engine

from app.core.engine import drain_events
from app.modules.nodes.policy import is_listed, is_web_supported

def list_nodes(engine: Engine, bucket: str) -> dict:
    """List node types usable in a workspace.

    Args:
        engine (Engine): Running engine.
        bucket (str): Workspace id (its custom nodes live in this bucket).
    Returns:
        dict: `{"builtin": [...], "custom": [...]}` of node descriptors, filtered to web-supported nodes.
    Raises:
        HTTPException: 400 if the engine reports a failure.
    """
    result = drain_events(engine.node_library.describe_nodes(bucket=bucket))
    if result["event"] == "failed":
        raise HTTPException(status_code=400, detail=result["error"])

    registry = engine.registry_provider.get(bucket)
    data = result["data"]
    for group in ("builtin", "custom"):
        data[group] = [d for d in data[group] if is_web_supported(registry.get(d["type"]))]
        for descriptor in data[group]:
            # The bucket is always the workspace id, so users must not be able to set it.
            descriptor["optional"].pop("bucket", None)
            descriptor["listed"] = is_listed(registry.get(descriptor["type"]))
    return data

def register_node(engine: Engine, bucket: str, name: str, expression: str, description: str | None) -> dict:
    """Register a custom transform node.

    Args:
        engine (Engine): Running engine.
        bucket (str): Workspace id.
        name (str): Node name to register.
        expression (str): Transform expression the node evaluates.
        description (str | None): Optional help text.
    Returns:
        dict: Engine data describing the new node.
    Raises:
        HTTPException: 400 if registration fails (e.g. invalid expression).
    """
    result = drain_events(engine.node_library.register_transform(name, expression, description, bucket=bucket))
    if result["event"] == "failed":
        raise HTTPException(status_code=400, detail=result["error"])
    return result["data"]

def unregister_node(engine: Engine, bucket: str, name: str) -> None:
    """Remove a custom node.

    Args:
        engine (Engine): Running engine.
        bucket (str): Workspace id.
        name (str): Node name to remove.
    Raises:
        HTTPException: 400 if the engine reports a failure.
    """
    result = drain_events(engine.node_library.unregister_node(name, bucket=bucket))
    if result["event"] == "failed":
        raise HTTPException(status_code=400, detail=result["error"])
