from types import SimpleNamespace

import pytest

from app.modules.nodes import policy


def op(category="transform", context=(), required=(), key="demo.node"):
    return SimpleNamespace(registry_key=key, category=category, context=list(context), required=list(required))


@pytest.mark.parametrize("forced", [True, False])
def test_wb_tc_35_visibility_override(monkeypatch, forced):
    monkeypatch.setitem(policy.NODE_VISIBILITY_OVERRIDES, "demo.node", forced)
    unsafe_io = op(category="io", context=["reader_factory"])
    assert policy.is_web_supported(unsafe_io) is forced


def test_wb_tc_36_non_io_node_is_supported():
    assert policy.is_web_supported(op(category="transform", required=["path"])) is True


@pytest.mark.parametrize("ctx", ["reader_factory", "writer_factory"])
def test_wb_tc_37_io_node_with_unsafe_context(ctx):
    assert policy.is_web_supported(op(category="io", context=[ctx])) is False


@pytest.mark.parametrize("field", ["path", "dsn", "bucket"])
def test_wb_tc_38_io_node_with_unsafe_required_field(field):
    assert policy.is_web_supported(op(category="io", required=[field, "format"])) is False


def test_wb_tc_39_safe_io_node():
    assert policy.is_web_supported(op(category="io", context=["engine"], required=["format"])) is True
