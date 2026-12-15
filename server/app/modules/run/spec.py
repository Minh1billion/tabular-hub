from app.core.exceptions import AppError
from app.modules.nodes.policy import is_web_supported

def strip_bucket_params(spec: dict) -> dict:
    nodes = []
    for n in spec.get("nodes", []):
        params = n.get("params", {})
        if "bucket" in params:
            n = {**n, "params": {k: v for k, v in params.items() if k != "bucket"}}
        nodes.append(n)
    return {**spec, "nodes": nodes}

def _coerce_value(value, spec):
    if spec is float and isinstance(value, int) and not isinstance(value, bool):
        return float(value)
    if isinstance(spec, tuple) and len(spec) == 2 and spec[0] is list and spec[1] is float and isinstance(value, list):
        return [_coerce_value(item, float) for item in value]
    return value

def coerce_param_types(spec: dict, registry) -> dict:
    nodes = []
    for n in spec.get("nodes", []):
        try:
            operator_cls = registry.get(n["type"])
        except KeyError:
            nodes.append(n)
            continue
        specs = {**operator_cls.required, **{key: item[0] for key, item in operator_cls.optional.items()}}
        params = n.get("params", {})
        nodes.append({**n, "params": {key: _coerce_value(value, specs[key]) if key in specs else value for key, value in params.items()}})
    return {**spec, "nodes": nodes}

def assert_web_supported_nodes(spec: dict, registry) -> None:
    for n in spec.get("nodes", []):
        try:
            operator_cls = registry.get(n["type"])
        except KeyError:
            continue
        if not is_web_supported(operator_cls):
            raise AppError(f"Node type '{n['type']}' is not supported in the web app")