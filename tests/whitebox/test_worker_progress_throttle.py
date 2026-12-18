import pytest

from app.worker import processor

NODE = "n1"


@pytest.fixture
def clock(monkeypatch):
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


@pytest.mark.test_id("WB-269")
def test_event_without_node_id(clock):
    state = {}
    assert processor._should_persist_progress(state, ev(node_id=None)) is True
    assert state == {}


@pytest.mark.test_id("WB-270")
def test_first_event_without_rows(clock):
    state = {}
    assert processor._should_persist_progress(state, ev()) is True
    assert state[NODE] == (100.0, None)


@pytest.mark.test_id("WB-271")
def test_first_event_with_rows(clock):
    state = {}
    assert processor._should_persist_progress(state, ev(10, 100)) is True
    assert state[NODE] == (100.0, 10.0)


@pytest.mark.test_id("WB-272")
def test_percent_delta_reaches_threshold(clock):
    state = {NODE: (99.5, 10.0)}
    assert processor._should_persist_progress(state, ev(20, 100)) is True
    assert state[NODE] == (100.0, 20.0)


@pytest.mark.test_id("WB-273")
def test_small_delta_and_short_elapsed(clock):
    state = {NODE: (99.5, 10.0)}
    assert processor._should_persist_progress(state, ev(12, 100)) is False
    assert state[NODE] == (99.5, 10.0)


@pytest.mark.test_id("WB-274")
def test_last_percent_unknown(clock):
    state = {NODE: (99.5, None)}
    assert processor._should_persist_progress(state, ev(20, 100)) is False
    assert state[NODE] == (99.5, None)


@pytest.mark.test_id("WB-275")
def test_elapsed_reaches_interval(clock):
    state = {NODE: (98.0, 10.0)}
    assert processor._should_persist_progress(state, ev(11, 100)) is True
    assert state[NODE] == (100.0, 11.0)


@pytest.mark.test_id("WB-276")
def test_percent_delta_exactly_threshold(clock):
    state = {NODE: (99.5, 45.0)}
    assert processor._should_persist_progress(state, ev(50, 100)) is True


@pytest.mark.test_id("WB-277")
def test_total_zero_gives_unknown_percent(clock):
    state = {}
    assert processor._should_persist_progress(state, ev(10, 0)) is True
    assert state[NODE] == (100.0, None)


@pytest.mark.test_id("WB-278")
def test_current_percent_unknown_with_known_last(clock):
    state = {NODE: (99.5, 10.0)}
    assert processor._should_persist_progress(state, ev()) is False


@pytest.mark.test_id("WB-279")
def test_unknown_total_short_elapsed_not_persisted(clock):
    state = {NODE: (99.5, None)}
    assert processor._should_persist_progress(state, ev(5_000)) is False
    assert state[NODE] == (99.5, None)


@pytest.mark.test_id("WB-280")
def test_unknown_total_elapsed_reaches_interval(clock):
    state = {NODE: (98.0, None)}
    assert processor._should_persist_progress(state, ev(5_000)) is True
    assert state[NODE] == (100.0, None)
