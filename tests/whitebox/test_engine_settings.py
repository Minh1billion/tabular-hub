from datetime import timedelta

import pytest

from app.core.config import Settings, settings
from app.core.engine import _build_engine_settings


@pytest.mark.test_id("WB-107")
def test_engine_cleanup_defaults_sweep_hourly_after_a_day():
    fields = Settings.model_fields

    assert fields["ENGINE_CLEANUP_INTERVAL_SECONDS"].default == 3600
    assert fields["ENGINE_CLEANUP_MIN_AGE_SECONDS"].default == 86400


@pytest.mark.test_id("WB-108")
def test_engine_cleanup_follows_settings(monkeypatch):
    monkeypatch.setattr(settings, "ENGINE_CLEANUP_INTERVAL_SECONDS", 600)
    monkeypatch.setattr(settings, "ENGINE_CLEANUP_MIN_AGE_SECONDS", 7200)

    built = _build_engine_settings()

    assert built.cleanup_interval == timedelta(minutes=10)
    assert built.cleanup_min_age == timedelta(hours=2)


@pytest.mark.test_id("WB-109")
@pytest.mark.parametrize("seconds", [0, -1])
def test_engine_cleanup_can_be_disabled(monkeypatch, seconds):
    monkeypatch.setattr(settings, "ENGINE_CLEANUP_INTERVAL_SECONDS", seconds)

    assert _build_engine_settings().cleanup_interval is None
