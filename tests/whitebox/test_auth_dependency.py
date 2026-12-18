import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.api import dependencies as deps
from app.core.exceptions import UnauthorizedError
from app.core.security import create_access_token


def req(cookies=None, headers=None, query=None):
    return SimpleNamespace(cookies=cookies or {}, headers=headers or {}, query_params=query or {})


@pytest.mark.test_id("WB-007")
def test_token_from_cookie():
    assert deps._extract_token(req(cookies={"access_token": "c-token"})) == "c-token"


@pytest.mark.test_id("WB-008")
def test_token_from_bearer_header():
    assert deps._extract_token(req(headers={"Authorization": "Bearer h-token"})) == "h-token"


@pytest.mark.test_id("WB-009")
def test_query_string_token_is_ignored():
    assert deps._extract_token(req(query={"token": "q-token"})) is None


@pytest.mark.test_id("WB-010")
def test_cookie_has_priority_over_header():
    r = req(cookies={"access_token": "c"}, headers={"Authorization": "Bearer h"})
    assert deps._extract_token(r) == "c"


@pytest.mark.test_id("WB-011")
def test_non_bearer_header_is_ignored():
    r = req(headers={"Authorization": "Basic abc"}, query={"token": "q"})
    assert deps._extract_token(r) is None


@pytest.mark.test_id("WB-012")
def test_bearer_scheme_is_case_insensitive_and_trimmed():
    assert deps._extract_token(req(headers={"Authorization": "bearer   tok  "})) == "tok"


@pytest.mark.test_id("WB-013")
def test_no_token_anywhere():
    assert deps._extract_token(req()) is None


@pytest.fixture(autouse=True)
def not_revoked(monkeypatch):
    monkeypatch.setattr(deps, "is_token_revoked", lambda db, jti: False)


def db_returning(user):
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = user
    return db


@pytest.mark.test_id("WB-014")
def test_missing_token():
    with pytest.raises(UnauthorizedError) as exc:
        deps.get_current_user(req(), db_returning(None))
    assert exc.value.detail == "Not authenticated"


@pytest.mark.test_id("WB-015")
def test_invalid_token():
    with pytest.raises(UnauthorizedError) as exc:
        deps.get_current_user(req(cookies={"access_token": "garbage"}), db_returning(None))
    assert exc.value.detail == "Invalid or expired token"


@pytest.mark.test_id("WB-016")
def test_user_not_found():
    token = create_access_token(str(uuid.uuid4()))
    with pytest.raises(UnauthorizedError) as exc:
        deps.get_current_user(req(cookies={"access_token": token}), db_returning(None))
    assert exc.value.detail == "User not found"


@pytest.mark.test_id("WB-017")
def test_valid_user():
    user = SimpleNamespace(id=uuid.uuid4())
    token = create_access_token(str(user.id))
    assert deps.get_current_user(req(cookies={"access_token": token}), db_returning(user)) is user
