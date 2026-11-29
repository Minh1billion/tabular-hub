"""WB-06 - _extract_token (V(G)=3) va get_current_user (V(G)=4) trong app/dependencies.py."""
import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app import dependencies as deps
from app.core.exceptions import UnauthorizedError
from app.core.security import create_access_token


def req(cookies=None, headers=None, query=None):
    return SimpleNamespace(cookies=cookies or {}, headers=headers or {}, query_params=query or {})


# ---------------------------------------------------------------- _extract_token
# P1: lay token tu cookie
def test_wb_tc_40_token_from_cookie():
    assert deps._extract_token(req(cookies={"access_token": "c-token"})) == "c-token"


# P2: lay token tu header Authorization: Bearer
def test_wb_tc_41_token_from_bearer_header():
    assert deps._extract_token(req(headers={"Authorization": "Bearer h-token"})) == "h-token"


# P3: lay token tu query string
def test_wb_tc_42_token_from_query_string():
    assert deps._extract_token(req(query={"token": "q-token"})) == "q-token"


# Bo sung: cookie duoc uu tien hon header; header khong phai Bearer thi roi xuong query; khong co gi -> None
def test_wb_tc_43_cookie_has_priority_over_header():
    r = req(cookies={"access_token": "c"}, headers={"Authorization": "Bearer h"})
    assert deps._extract_token(r) == "c"


def test_wb_tc_44_non_bearer_header_falls_back_to_query():
    r = req(headers={"Authorization": "Basic abc"}, query={"token": "q"})
    assert deps._extract_token(r) == "q"


def test_wb_tc_45_bearer_scheme_is_case_insensitive_and_trimmed():
    assert deps._extract_token(req(headers={"Authorization": "bearer   tok  "})) == "tok"


def test_wb_tc_46_no_token_anywhere():
    assert deps._extract_token(req()) is None


# ------------------------------------------------------------- get_current_user
def db_returning(user):
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = user
    return db


# P1: khong co token
def test_wb_tc_47_missing_token():
    with pytest.raises(UnauthorizedError) as exc:
        deps.get_current_user(req(), db_returning(None))
    assert exc.value.detail == "Not authenticated"


# P2: token sai / het han
def test_wb_tc_48_invalid_token():
    with pytest.raises(UnauthorizedError) as exc:
        deps.get_current_user(req(cookies={"access_token": "garbage"}), db_returning(None))
    assert exc.value.detail == "Invalid or expired token"


# P3: token hop le nhung user khong ton tai
def test_wb_tc_49_user_not_found():
    token = create_access_token(str(uuid.uuid4()))
    with pytest.raises(UnauthorizedError) as exc:
        deps.get_current_user(req(cookies={"access_token": token}), db_returning(None))
    assert exc.value.detail == "User not found"


# P4: hop le -> tra ve user
def test_wb_tc_50_valid_user():
    user = SimpleNamespace(id=uuid.uuid4())
    token = create_access_token(str(user.id))
    assert deps.get_current_user(req(cookies={"access_token": token}), db_returning(user)) is user
