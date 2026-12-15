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


def test_wb_tc_50_cookie_post_from_foreign_origin_is_blocked():
    r = _client().post("/auth/logout", headers={"Origin": EVIL})
    assert r.status_code == 403


def test_wb_tc_51_cookie_post_from_foreign_referer_is_blocked():
    r = _client().post("/auth/logout", headers={"Referer": f"{EVIL}/page"})
    assert r.status_code == 403


def test_wb_tc_52_cookie_post_from_frontend_origin_passes():
    r = _client().post("/auth/logout", headers={"Origin": ALLOWED})
    assert r.status_code == 204


def test_wb_tc_53_get_from_foreign_origin_is_not_blocked():
    r = _client().get("/health", headers={"Origin": EVIL})
    assert r.status_code == 200


def test_wb_tc_54_post_without_cookie_is_not_blocked():
    r = _client(cookie=False).post("/auth/logout", headers={"Origin": EVIL})
    assert r.status_code == 204


def test_wb_tc_55_bearer_post_is_not_blocked():
    c = _client()
    r = c.post("/auth/logout", headers={"Origin": EVIL, "Authorization": "Bearer t"})
    assert r.status_code == 204
