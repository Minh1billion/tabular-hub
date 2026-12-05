"""WB-04 - _should_persist_progress (app/worker/processor.py). V(G) = 6, 6 basis paths."""
import pytest

from app.worker import processor

NODE = "n1"


@pytest.fixture
def clock(monkeypatch):
    """Co dinh time.monotonic() va nguong cau hinh (interval = 2s, percent = 5%)."""
    holder = {"now": 100.0}
    monkeypatch.setattr(processor.time, "monotonic", lambda: holder["now"])
    monkeypatch.setattr(processor.settings, "RUN_PROGRESS_PERSIST_MIN_INTERVAL_SECONDS", 2.0)
    monkeypatch.setattr(processor.settings, "RUN_PROGRESS_PERSIST_MIN_PERCENT", 5.0)
    return holder


def ev(processed=None, total=None, node_id=NODE):
    e = {"event": "node_progress"}
    if node_id is not None:
        e["node_id"] = node_id
    if processed is not None:
        e["rows_processed"] = processed
    if total is not None:
        e["rows_total"] = total
    return e


# P1: khong co node_id -> luon luu
def test_wb_tc_25_event_without_node_id(clock):
    state = {}
    assert processor._should_persist_progress(state, ev(node_id=None)) is True
    assert state == {}


# P2: lan dau thay node, khong co rows -> percent = None, luu
def test_wb_tc_26_first_event_without_rows(clock):
    state = {}
    assert processor._should_persist_progress(state, ev()) is True
    assert state[NODE] == (100.0, None)


# P3: lan dau thay node, co rows -> tinh percent, luu
def test_wb_tc_27_first_event_with_rows(clock):
    state = {}
    assert processor._should_persist_progress(state, ev(10, 100)) is True
    assert state[NODE] == (100.0, 10.0)


# P4: tien do tang >= 5% (du chua den interval) -> luu va cap nhat state
def test_wb_tc_28_percent_delta_reaches_threshold(clock):
    state = {NODE: (99.5, 10.0)}
    assert processor._should_persist_progress(state, ev(20, 100)) is True
    assert state[NODE] == (100.0, 20.0)


# P5: tien do tang < 5% va chua den interval -> khong luu, state giu nguyen
def test_wb_tc_29_small_delta_and_short_elapsed(clock):
    state = {NODE: (99.5, 10.0)}
    assert processor._should_persist_progress(state, ev(12, 100)) is False
    assert state[NODE] == (99.5, 10.0)


# P6: last_percent = None nen khong tinh duoc delta -> khong luu
def test_wb_tc_30_last_percent_unknown(clock):
    state = {NODE: (99.5, None)}
    assert processor._should_persist_progress(state, ev(20, 100)) is False
    assert state[NODE] == (99.5, None)


# Bo sung (condition coverage cho bieu thuc should_persist va cac toan tu and/or)
def test_wb_tc_31_elapsed_reaches_interval(clock):
    state = {NODE: (98.0, 10.0)}  # elapsed = 2.0 (bien: >=)
    assert processor._should_persist_progress(state, ev(11, 100)) is True
    assert state[NODE] == (100.0, 11.0)


def test_wb_tc_32_percent_delta_exactly_threshold(clock):
    state = {NODE: (99.5, 45.0)}
    assert processor._should_persist_progress(state, ev(50, 100)) is True  # delta = 5.0


def test_wb_tc_33_total_zero_gives_unknown_percent(clock):
    state = {}
    assert processor._should_persist_progress(state, ev(10, 0)) is True
    assert state[NODE] == (100.0, None)


def test_wb_tc_34_current_percent_unknown_with_known_last(clock):
    state = {NODE: (99.5, 10.0)}
    assert processor._should_persist_progress(state, ev()) is False
