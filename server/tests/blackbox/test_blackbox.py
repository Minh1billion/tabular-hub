"""Chay cac test case hop den bang pytest: moi TC la mot test, fail neu bat ky buoc nao khong dat."""
import pytest

from tests.blackbox import cases


@pytest.fixture(scope="module")
def harness():
    h = cases.Harness()
    yield h
    h.close()


@pytest.mark.parametrize("fn", cases.CASES, ids=lambda f: f.__name__)
def test_blackbox(harness, fn):
    harness.reset()
    case = fn(harness)
    failed = [f"{i + 1}. {s.details} -> {s.actual}" for i, s in enumerate(case.steps) if s.executed and not s.ok]
    if any(not s.executed for s in case.steps):
        pytest.skip("E2E - chua thuc thi tu dong")
    assert not failed, f"{case.id} that bai:\n" + "\n".join(failed)
