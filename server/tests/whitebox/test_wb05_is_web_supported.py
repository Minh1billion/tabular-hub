"""WB-05 - is_web_supported (app/nodes/policy.py). V(G) = 5, 5 basis paths."""
from types import SimpleNamespace

import pytest

from app.nodes import policy


def op(category="transform", context=(), required=(), key="demo.node"):
    return SimpleNamespace(registry_key=key, category=category, context=list(context), required=list(required))


# P1: co override -> tra ve gia tri override
@pytest.mark.parametrize("forced", [True, False])
def test_wb_tc_35_visibility_override(monkeypatch, forced):
    monkeypatch.setitem(policy.NODE_VISIBILITY_OVERRIDES, "demo.node", forced)
    # node ngoai y nghia: neu khong co override thi se bi chan, de chung minh override duoc uu tien
    unsafe_io = op(category="io", context=["reader_factory"])
    assert policy.is_web_supported(unsafe_io) is forced


# P2: node khong thuoc nhom io -> luon duoc ho tro
def test_wb_tc_36_non_io_node_is_supported():
    assert policy.is_web_supported(op(category="transform", required=["path"])) is True


# P3: node io dung reader_factory/writer_factory -> bi chan
@pytest.mark.parametrize("ctx", ["reader_factory", "writer_factory"])
def test_wb_tc_37_io_node_with_unsafe_context(ctx):
    assert policy.is_web_supported(op(category="io", context=[ctx])) is False


# P4: node io yeu cau path/dsn/bucket -> bi chan
@pytest.mark.parametrize("field", ["path", "dsn", "bucket"])
def test_wb_tc_38_io_node_with_unsafe_required_field(field):
    assert policy.is_web_supported(op(category="io", required=[field, "format"])) is False


# P5: node io an toan -> duoc ho tro
def test_wb_tc_39_safe_io_node():
    assert policy.is_web_supported(op(category="io", context=["engine"], required=["format"])) is True
