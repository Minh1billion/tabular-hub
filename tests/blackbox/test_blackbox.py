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
    failed = [f"{i + 1}. {s.details} -> {s.actual}" for i, s in enumerate(case.steps) if not s.ok]
    assert not failed, f"{case.id} failed:\n" + "\n".join(failed)
