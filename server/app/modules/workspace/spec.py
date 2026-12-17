from typing import Any

from app.core.exceptions import AppError

KIND_NODE = "node"
KIND_EDGE = "edge"

# (kind, id) pair identifying a lockable node or edge.
Element = tuple[str, str]

def edge_id(connection: dict[str, Any]) -> str:
    """Derive an id for a connection (connections have no id field).

    Args:
        connection (dict[str, Any]): Connection with `from`, `to` and optional `on`/`into` ports.
    Returns:
        str: Non-empty parts joined by `:`.
    """
    parts = (connection.get("from"), connection.get("to"), connection.get("on"), connection.get("into"))
    return ":".join(str(part) for part in parts if part)

def _index(spec: dict[str, Any] | None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Index a spec's nodes and edges by id.

    Args:
        spec (dict[str, Any] | None): Pipeline spec, possibly empty.
    Returns:
        tuple[dict, dict]: `(nodes_by_id, edges_by_id)`.
    """
    if not spec:
        return {}, {}
    nodes = {node["id"]: node for node in spec.get("nodes") or []}
    edges = {edge_id(connection): connection for connection in spec.get("connections") or []}
    return nodes, edges

def validate_structure(spec: dict[str, Any]) -> None:
    """Check that a spec is structurally sound before saving.

    Args:
        spec (dict[str, Any]): Pipeline spec with `nodes` and `connections` lists.
    Raises:
        AppError: Not lists, a node without a string id, duplicate node ids, a connection without
        `from`/`to`, or duplicate connections.
    """
    nodes = spec.get("nodes", [])
    connections = spec.get("connections", [])
    if not isinstance(nodes, list) or not isinstance(connections, list):
        raise AppError("Spec nodes and connections must be lists")

    node_ids: set[str] = set()
    for node in nodes:
        node_id = node.get("id") if isinstance(node, dict) else None
        if not isinstance(node_id, str) or not node_id:
            raise AppError("Every node must have a string id")
        if node_id in node_ids:
            raise AppError(f"Duplicate node id '{node_id}'")
        node_ids.add(node_id)

    edge_ids: set[str] = set()
    for connection in connections:
        if not isinstance(connection, dict) or not connection.get("from") or not connection.get("to"):
            raise AppError("Every connection must have 'from' and 'to'")
        key = edge_id(connection)
        if key in edge_ids:
            raise AppError(f"Duplicate connection '{key}'")
        edge_ids.add(key)

def touched_elements(old: dict[str, Any] | None, new: dict[str, Any]) -> set[Element]:
    """Find the existing elements a change modifies or removes (the ones that must not be locked by others).

    Args:
        old (dict[str, Any] | None): Saved spec.
        new (dict[str, Any]): Spec being saved.
    Returns:
        set[tuple[str, str]]: `(kind, id)` of nodes/edges that were changed or deleted.
    """
    old_nodes, old_edges = _index(old)
    new_nodes, new_edges = _index(new)

    touched: set[Element] = set()
    # Only old elements matter: a newly added element cannot be locked by anyone yet.
    for node_id, node in old_nodes.items():
        if node_id not in new_nodes or new_nodes[node_id] != node:
            touched.add((KIND_NODE, node_id))
    for key, connection in old_edges.items():
        if key not in new_edges or new_edges[key] != connection:
            touched.add((KIND_EDGE, key))
    return touched
