import os

import pytest
from fastapi.testclient import TestClient

from app.core import staging
from app.core.engine import _allowed_roots, _build_engine_settings
from app.core.paths import staging_root
from app.main import app


@pytest.mark.test_id("WB-192")
def test_local_path_stays_inside_staging_root():
    p = staging.local_path("ws/abc-file.csv")
    assert staging_root() in p.parents


@pytest.mark.test_id("WB-193")
@pytest.mark.parametrize(
    "key",
    [
        "/etc/passwd",
        "../x",
        "ws/../../x",
        "..",
        ".",
        "",
        pytest.param("C:/Windows/win.ini", marks=pytest.mark.skipif(os.name != "nt", reason="drive paths are Windows-only")),
    ],
)
def test_local_path_rejects_escape(key):
    with pytest.raises(ValueError):
        staging.local_path(key)


@pytest.mark.test_id("WB-194")
def test_staging_routes_reject_absolute_paths(tmp_path):
    secret = tmp_path / "secret.txt"
    secret.write_text("TOP-SECRET")
    client = TestClient(app)

    r = client.get(f"/staging/{secret}")
    assert r.status_code == 404
    assert "TOP-SECRET" not in r.text

    target = tmp_path / "planted.txt"
    r = client.post(f"/staging/{target}", files={"file": ("x", b"pwned")})
    assert r.status_code == 404
    assert not target.exists()


@pytest.mark.test_id("WB-195")
def test_staging_routes_still_work_for_normal_keys():
    client = TestClient(app)
    key = "ws-test/00000000-0000-0000-0000-000000000000-ok.csv"
    try:
        assert client.post(f"/staging/{key}", files={"file": ("x", b"a,b\n1,2\n")}).status_code == 204
        r = client.get(f"/staging/{key}")
        assert r.status_code == 200 and r.content == b"a,b\n1,2\n"
    finally:
        staging.delete(key)


@pytest.mark.test_id("WB-196")
def test_engine_allowed_roots_local_is_staging_only():
    assert _allowed_roots() == (str(staging_root()),)
    assert _build_engine_settings().allowed_roots == (str(staging_root()),)


@pytest.mark.test_id("WB-197")
def test_engine_allowed_roots_s3_blocks_all_file_access(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "ENGINE_BACKEND", "s3")
    assert _allowed_roots() == ()


@pytest.mark.test_id("WB-198")
def test_engine_rejects_file_reads_outside_staging(tmp_path):
    from tabular_manner.engine.lifecycle import EngineLifecycle

    lifecycle = EngineLifecycle(_build_engine_settings())
    engine = lifecycle.start()
    try:
        reader = engine.context_manager.get("reader_factory")
        with pytest.raises(ValueError, match="outside the allowed roots"):
            reader.read("file", path=str(tmp_path / "x.csv"), format="csv")
    finally:
        lifecycle.stop()
