from types import SimpleNamespace

import pytest

from app.nodes import policy
from app.run.spec import coerce_param_types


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


def test_wb_tc_39_integer_becomes_float_for_float_param():
    out = run({"exponent": 2}, op(required={"exponent": float}))
    assert out["exponent"] == 2.0
    assert isinstance(out["exponent"], float)


def test_wb_tc_40_optional_float_is_coerced():
    out = run({"lower": 0, "upper": 5}, op(optional={"lower": (float, None), "upper": (float, None)}))
    assert all(isinstance(out[key], float) for key in ("lower", "upper"))


def test_wb_tc_41_list_of_float_is_coerced():
    out = run({"breaks": [1, 2.5, 10]}, op(required={"breaks": (list, float)}))
    assert out["breaks"] == [1.0, 2.5, 10.0]
    assert all(isinstance(item, float) for item in out["breaks"])


@pytest.mark.parametrize("value", [True, False])
def test_wb_tc_42_bool_is_left_untouched(value):
    assert run({"flag": value}, op(required={"flag": float}))["flag"] is value


def test_wb_tc_43_int_param_stays_int():
    out = run({"n": 3}, op(required={"n": int}))
    assert out["n"] == 3 and isinstance(out["n"], int)


def test_wb_tc_44_unknown_node_and_unknown_param_pass_through():
    spec = {"nodes": [{"id": "n1", "type": "missing", "params": {"x": 1}}, {"id": "n2", "type": "demo", "params": {"extra": 1}}]}
    out = coerce_param_types(spec, Registry(demo=op()))
    assert out["nodes"][0]["params"] == {"x": 1}
    assert out["nodes"][1]["params"] == {"extra": 1}


def test_wb_tc_45_palette_hidden_nodes_are_unlisted_but_supported():
    hidden = SimpleNamespace(registry_key="limit", category="transform", context=[], required=["n"])
    visible = SimpleNamespace(registry_key="head", category="transform", context=[], required=["n"])
    assert policy.is_listed(hidden) is False
    assert policy.is_web_supported(hidden) is True
    assert policy.is_listed(visible) is True
