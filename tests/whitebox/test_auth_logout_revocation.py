import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from jose import jwt

from app.api import dependencies as deps
from app.modules.auth import service
from app.modules.auth.models import RevokedToken, User
from app.core.config import settings
from app.core.exceptions import UnauthorizedError
from app.core.security import create_access_token, decode_token_claims


def make_user(db):
    user = User(email=f"{uuid.uuid4().hex}@t.invalid")
    db.add(user)
    db.commit()
    return user


def request_with(token):
    return SimpleNamespace(cookies={"access_token": token}, headers={})


@pytest.mark.test_id("WB-018")
def test_each_token_has_a_unique_jti():
    a = decode_token_claims(create_access_token("u"))
    b = decode_token_claims(create_access_token("u"))
    assert a["jti"] and a["jti"] != b["jti"]


@pytest.mark.test_id("WB-019")
def test_revoke_stores_jti_with_token_expiry(db):
    token = create_access_token("u")
    service.revoke_token(db, token)
    row = db.query(RevokedToken).one()
    claims = decode_token_claims(token)
    assert row.jti == claims["jti"]
    expires_at = (
        row.expires_at
        if row.expires_at.tzinfo is not None
        else row.expires_at.replace(tzinfo=timezone.utc)
    )
    assert int(expires_at.timestamp()) == claims["exp"]
    assert service.is_token_revoked(db, claims["jti"]) is True


@pytest.mark.test_id("WB-020")
def test_revoking_twice_is_idempotent(db):
    token = create_access_token("u")
    service.revoke_token(db, token)
    service.revoke_token(db, token)
    assert db.query(RevokedToken).count() == 1


@pytest.mark.test_id("WB-021")
@pytest.mark.parametrize("token", ["garbage", None])
def test_invalid_token_revokes_nothing(db, token):
    if token is not None:
        service.revoke_token(db, token)
    assert db.query(RevokedToken).count() == 0


@pytest.mark.test_id("WB-022")
def test_token_without_jti_revokes_nothing(db):
    token = jwt.encode(
        {"sub": "u", "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        settings.JWT_SECRET,
        algorithm=settings.JWT_ALGORITHM,
    )
    service.revoke_token(db, token)
    assert db.query(RevokedToken).count() == 0


@pytest.mark.test_id("WB-023")
def test_expired_revocations_are_purged_on_next_logout(db):
    db.add(RevokedToken(jti="old", expires_at=datetime.now(timezone.utc) - timedelta(days=1)))
    db.commit()
    service.revoke_token(db, create_access_token("u"))
    assert db.query(RevokedToken).filter_by(jti="old").count() == 0
    assert db.query(RevokedToken).count() == 1


@pytest.mark.test_id("WB-024")
def test_revoked_token_is_rejected_by_auth_dependency(db):
    user = make_user(db)
    token = create_access_token(str(user.id))
    assert deps.get_current_user(request_with(token), db).id == user.id
    service.revoke_token(db, token)
    with pytest.raises(UnauthorizedError) as exc:
        deps.get_current_user(request_with(token), db)
    assert exc.value.detail == "Session has been signed out"


@pytest.mark.test_id("WB-025")
def test_other_sessions_of_same_user_stay_valid(db):
    user = make_user(db)
    first = create_access_token(str(user.id))
    second = create_access_token(str(user.id))
    service.revoke_token(db, first)
    assert deps.get_current_user(request_with(second), db).id == user.id


@pytest.mark.test_id("WB-026")
def test_failed_revocation_propagates_so_cookie_is_kept(monkeypatch):
    from app.modules.auth import router as auth_router

    def boom(db, token):
        raise RuntimeError("db down")

    monkeypatch.setattr(auth_router, "revoke_token", boom)
    with pytest.raises(RuntimeError):
        auth_router.logout(request_with(create_access_token("u")), MagicMock(), MagicMock())
