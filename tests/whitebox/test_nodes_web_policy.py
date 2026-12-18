from types import SimpleNamespace

import pytest

from app.modules.nodes import policy


def op(category="transform", context=(), required=(), key="demo.node"):
    return SimpleNamespace(registry_key=key, category=category, context=list(context), required=list(required))


@pytest.mark.test_id("WB-112")
@pytest.mark.parametrize("forced", [True, False])
def test_visibility_override(monkeypatch, forced):
    monkeypatch.setitem(policy.NODE_VISIBILITY_OVERRIDES, "demo.node", forced)
    unsafe_io = op(category="io", context=["reader_factory"])
    assert policy.is_web_supported(unsafe_io) is forced


@pytest.mark.test_id("WB-113")
def test_non_io_node_is_supported():
    assert policy.is_web_supported(op(category="transform", required=["path"])) is True


@pytest.mark.test_id("WB-114")
@pytest.mark.parametrize("ctx", ["reader_factory", "writer_factory"])
def test_io_node_with_unsafe_context(ctx):
    assert policy.is_web_supported(op(category="io", context=[ctx])) is False


@pytest.mark.test_id("WB-115")
@pytest.mark.parametrize("field", ["path", "dsn", "bucket"])
def test_io_node_with_unsafe_required_field(field):
    assert policy.is_web_supported(op(category="io", required=[field, "format"])) is False


@pytest.mark.test_id("WB-116")
def test_safe_io_node():
    assert policy.is_web_supported(op(category="io", context=["engine"], required=["format"])) is True
