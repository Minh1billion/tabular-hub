import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app

ALLOWED = settings.FRONTEND_URL
EVIL = "https://evil.example"


def _client(cookie=True):
    c = TestClient(app)
    if cookie:
        c.cookies.set("access_token", "x")
    return c


@pytest.mark.test_id("WB-001")
def test_cookie_post_from_foreign_origin_is_blocked():
    r = _client().post("/auth/logout", headers={"Origin": EVIL})
    assert r.status_code == 403


@pytest.mark.test_id("WB-002")
def test_cookie_post_from_foreign_referer_is_blocked():
    r = _client().post("/auth/logout", headers={"Referer": f"{EVIL}/page"})
    assert r.status_code == 403


@pytest.mark.test_id("WB-003")
def test_cookie_post_from_frontend_origin_passes():
    r = _client().post("/auth/logout", headers={"Origin": ALLOWED})
    assert r.status_code == 204


@pytest.mark.test_id("WB-004")
def test_get_from_foreign_origin_is_not_blocked():
    r = _client().get("/health", headers={"Origin": EVIL})
    assert r.status_code == 200


@pytest.mark.test_id("WB-005")
def test_post_without_cookie_is_not_blocked():
    r = _client(cookie=False).post("/auth/logout", headers={"Origin": EVIL})
    assert r.status_code == 204


@pytest.mark.test_id("WB-006")
def test_bearer_post_is_not_blocked():
    c = _client()
    r = c.post("/auth/logout", headers={"Origin": EVIL, "Authorization": "Bearer t"})
    assert r.status_code == 204
