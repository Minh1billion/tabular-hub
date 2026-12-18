import pytest
from sqlalchemy.exc import IntegrityError

from app.modules.auth import service
from app.modules.auth.models import OAuthAccount, User
from app.core.exceptions import AppError


def sign_in(db, *, email="a@t.invalid", verified=True, provider="github", pid="1", token="t"):
    return service.get_or_create_user(
        db,
        email=email,
        email_verified=verified,
        display_name="n",
        avatar_url=None,
        provider=provider,
        provider_user_id=pid,
        access_token=token,
    )


@pytest.mark.test_id("WB-027")
def test_new_verified_email_creates_user_and_link(db):
    user = sign_in(db)
    assert user.email == "a@t.invalid"
    assert db.query(OAuthAccount).filter_by(user_id=user.id).count() == 1


@pytest.mark.test_id("WB-028")
def test_unverified_email_is_rejected_without_creating_anything(db):
    with pytest.raises(AppError):
        sign_in(db, verified=False)
    assert db.query(User).count() == 0
    assert db.query(OAuthAccount).count() == 0


@pytest.mark.test_id("WB-029")
def test_unverified_email_cannot_link_to_existing_user(db):
    victim = sign_in(db, provider="google", pid="g1")
    with pytest.raises(AppError):
        sign_in(db, verified=False, provider="github", pid="gh9")
    assert db.query(OAuthAccount).filter_by(user_id=victim.id).count() == 1


@pytest.mark.test_id("WB-030")
def test_verified_email_links_second_provider_to_same_user(db):
    first = sign_in(db, provider="google", pid="g1")
    second = sign_in(db, provider="github", pid="gh1")
    assert first.id == second.id
    assert db.query(OAuthAccount).filter_by(user_id=first.id).count() == 2


@pytest.mark.test_id("WB-031")
def test_email_is_matched_case_insensitively(db):
    first = sign_in(db, email="Alice@T.invalid", provider="google", pid="g1")
    second = sign_in(db, email="alice@t.invalid ", provider="github", pid="gh1")
    assert first.id == second.id
    assert first.email == "alice@t.invalid"
    assert db.query(User).count() == 1


@pytest.mark.test_id("WB-032")
def test_returning_user_updates_token_even_if_email_unverified(db):
    user = sign_in(db, token="old")
    again = sign_in(db, verified=False, token="new")
    assert again.id == user.id
    assert db.query(OAuthAccount).one().access_token == "new"


@pytest.mark.test_id("WB-033")
def test_integrity_error_is_retried_once(db, monkeypatch):
    sign_in(db, provider="google", pid="g1")
    real_commit = db.commit
    calls = {"n": 0}

    def flaky_commit():
        calls["n"] += 1
        if calls["n"] == 1:
            raise IntegrityError("stmt", {}, Exception("duplicate"))
        real_commit()

    monkeypatch.setattr(db, "commit", flaky_commit)
    user = sign_in(db, provider="github", pid="gh1")
    assert user.email == "a@t.invalid"
    assert db.query(OAuthAccount).count() == 2
