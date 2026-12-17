import uuid
from datetime import datetime, timedelta, timezone

from jose import JWTError, jwt

from app.core.config import settings

def create_access_token(subject: str) -> str:
    """Issue a signed JWT for a user.

    Args:
        subject (str): User id stored in the `sub` claim.
    Returns:
        str: Encoded token that expires after `ACCESS_TOKEN_EXPIRE_MINUTES`.
    """
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    # jti is a unique token id so individual tokens can be revoked on logout.
    payload = {"sub": subject, "exp": expire, "jti": uuid.uuid4().hex}
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)

def decode_token_claims(token: str) -> dict | None:
    """Verify and decode a JWT.

    Args:
        token (str): Encoded JWT from the cookie/header.
    Returns:
        dict | None: All claims, or None if the signature or expiry check fails.
    """
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        return None

def decode_access_token(token: str) -> str | None:
    """Extract the user id from a JWT.

    Args:
        token (str): Encoded JWT.
    Returns:
        str | None: The `sub` claim (user id), or None if the token is invalid.
    """
    claims = decode_token_claims(token)
    return claims.get("sub") if claims else None
