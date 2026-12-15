from app.core.exceptions import AppError
from app.modules.nodes.policy import is_web_supported

def strip_bucket_params(spec: dict) -> dict:
    """Remove client-supplied `bucket` params from all nodes.

    Args:
        spec (dict): Pipeline spec with a `nodes` list.
    Returns:
        dict: Copy of the spec without `bucket` params (the bucket is always the workspace id).
    """
    nodes = []
    for n in spec.get("nodes", []):
        params = n.get("params", {})
        # The bucket is derived from the workspace id on the server; a client-chosen one could point at another
        # workspace's data.
        if "bucket" in params:
            n = {**n, "params": {k: v for k, v in params.items() if k != "bucket"}}
        nodes.append(n)
    return {**spec, "nodes": nodes}

def _coerce_value(value, spec):
    """Convert one JSON value to the type an operator declares.

    Args:
        value (Any): Param value from the spec.
        spec (type | tuple): Declared type; `float` or `(list, float)` trigger conversion.
    Returns:
        Any: int -> float (not bool) and lists of floats converted; otherwise unchanged.
    """
    if spec is float and isinstance(value, int) and not isinstance(value, bool):
        return float(value)
    if isinstance(spec, tuple) and len(spec) == 2 and spec[0] is list and spec[1] is float and isinstance(value, list):
        return [_coerce_value(item, float) for item in value]
    return value

def coerce_param_types(spec: dict, registry) -> dict:
    """Fix param types after JSON round-trips (e.g. `1` where a float is expected).

    Args:
        spec (dict): Pipeline spec.
        registry (Registry): Operator registry of the workspace.
    Returns:
        dict: Copy of the spec with params coerced per operator declarations; unknown node types are left as is.
    """
    nodes = []
    for n in spec.get("nodes", []):
        try:
            operator_cls = registry.get(n["type"])
        except KeyError:
            nodes.append(n)
            continue
        # Required params map to a type; optional ones map to (type, default), hence item[0].
        specs = {**operator_cls.required, **{key: item[0] for key, item in operator_cls.optional.items()}}
        params = n.get("params", {})
        nodes.append({**n, "params": {key: _coerce_value(value, specs[key]) if key in specs else value for key, value in params.items()}})
    return {**spec, "nodes": nodes}

def assert_web_supported_nodes(spec: dict, registry) -> None:
    """Reject specs that use node types hidden from the web app.

    Args:
        spec (dict): Pipeline spec.
        registry (Registry): Operator registry of the workspace.
    Raises:
        AppError: A node type is not web-supported (unknown types are skipped; the engine reports them).
    """
    for n in spec.get("nodes", []):
        try:
            operator_cls = registry.get(n["type"])
        except KeyError:
            continue
        if not is_web_supported(operator_cls):
            raise AppError(f"Node type '{n['type']}' is not supported in the web app")