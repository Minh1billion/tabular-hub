from types import SimpleNamespace

import pytest

from app.modules.nodes import policy
from app.modules.run.spec import coerce_param_types


class Registry:
    def __init__(self, **classes):
        self._classes = classes

    def get(self, key):
        return self._classes[key]


def op(required=None, optional=None, key="demo"):
    return SimpleNamespace(registry_key=key, required=required or {}, optional=optional or {})


def run(params, cls):
    spec = {"nodes": [{"id": "n1", "type": "demo", "params": params}]}
    return coerce_param_types(spec, Registry(demo=cls))["nodes"][0]["params"]


@pytest.mark.test_id("WB-173")
def test_int_becomes_float_for_required_and_optional_float_params():
    out = run({"exponent": 2, "lower": 0}, op(required={"exponent": float}, optional={"lower": (float, None)}))
    assert out == {"exponent": 2.0, "lower": 0.0}
    assert all(isinstance(v, float) for v in out.values())


@pytest.mark.test_id("WB-174")
def test_list_of_float_is_coerced():
    out = run({"breaks": [1, 2.5, 10]}, op(required={"breaks": (list, float)}))
    assert out["breaks"] == [1.0, 2.5, 10.0]
    assert all(isinstance(item, float) for item in out["breaks"])


@pytest.mark.test_id("WB-175")
@pytest.mark.parametrize("value", [True, False])
def test_bool_is_left_untouched(value):
    assert run({"flag": value}, op(required={"flag": float}))["flag"] is value


@pytest.mark.test_id("WB-176")
def test_unknown_node_and_unknown_param_pass_through():
    spec = {"nodes": [{"id": "n1", "type": "missing", "params": {"x": 1}}, {"id": "n2", "type": "demo", "params": {"extra": 1}}]}
    out = coerce_param_types(spec, Registry(demo=op()))
    assert out["nodes"][0]["params"] == {"x": 1}
    assert out["nodes"][1]["params"] == {"extra": 1}


@pytest.mark.test_id("WB-177")
def test_palette_hidden_nodes_are_unlisted_but_supported():
    hidden = SimpleNamespace(registry_key="limit", category="transform", context=[], required=["n"])
    visible = SimpleNamespace(registry_key="head", category="transform", context=[], required=["n"])
    assert policy.is_listed(hidden) is False
    assert policy.is_web_supported(hidden) is True
    assert policy.is_listed(visible) is True
