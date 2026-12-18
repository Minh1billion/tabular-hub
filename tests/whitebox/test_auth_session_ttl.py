"""A session lasts 7 days."""

import pytest
from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.core.security import create_access_token, decode_token_claims

SEVEN_DAYS = timedelta(days=7)


@pytest.mark.test_id("WB-034")
def test_default_session_lifetime_is_seven_days():
    assert timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES) == SEVEN_DAYS


@pytest.mark.test_id("WB-035")
def test_issued_token_expires_in_seven_days():
    claims = decode_token_claims(create_access_token("user-1"))
    remaining = datetime.fromtimestamp(claims["exp"], tz=timezone.utc) - datetime.now(timezone.utc)
    assert SEVEN_DAYS - timedelta(minutes=1) < remaining <= SEVEN_DAYS


@pytest.mark.test_id("WB-036")
def test_issued_token_belongs_to_the_signed_in_user():
    assert decode_token_claims(create_access_token("user-1"))["sub"] == "user-1"
