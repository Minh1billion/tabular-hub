from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.models import OAuthAccount, User
from app.config import settings
from app.core.exceptions import AppError

def get_or_create_local_user(db: Session) -> User:
    user = db.query(User).filter(User.email == settings.LOCAL_USER_EMAIL).first()
    if user:
        return user
    user = User(email=settings.LOCAL_USER_EMAIL, display_name=settings.LOCAL_USER_NAME)
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return db.query(User).filter(User.email == settings.LOCAL_USER_EMAIL).one()
    db.refresh(user)
    return user

def _find_oauth_account(db: Session, provider: str, provider_user_id: str) -> OAuthAccount | None:
    return (
        db.query(OAuthAccount)
        .filter(
            OAuthAccount.provider == provider,
            OAuthAccount.provider_user_id == provider_user_id,
        )
        .first()
    )

def get_or_create_user(
    db: Session,
    *,
    email: str,
    email_verified: bool,
    display_name: str | None,
    avatar_url: str | None,
    provider: str,
    provider_user_id: str,
    access_token: str | None,
    _retry: bool = True,
) -> User:
    email = email.strip().lower()

    oauth_account = _find_oauth_account(db, provider, provider_user_id)
    if oauth_account:
        oauth_account.access_token = access_token
        db.commit()
        db.refresh(oauth_account)
        return oauth_account.user

    if not email_verified:
        raise AppError("Email is not verified by the sign-in provider")

    try:
        user = db.query(User).filter(func.lower(User.email) == email).first()
        if not user:
            user = User(email=email, display_name=display_name, avatar_url=avatar_url)
            db.add(user)
            db.flush()

        db.add(
            OAuthAccount(
                user_id=user.id,
                provider=provider,
                provider_user_id=provider_user_id,
                access_token=access_token,
            )
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        if not _retry:
            raise
        return get_or_create_user(
            db,
            email=email,
            email_verified=email_verified,
            display_name=display_name,
            avatar_url=avatar_url,
            provider=provider,
            provider_user_id=provider_user_id,
            access_token=access_token,
            _retry=False,
        )
    db.refresh(user)
    return user
