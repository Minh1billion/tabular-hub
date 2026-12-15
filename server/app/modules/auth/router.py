from authlib.integrations.base_client import OAuthError
from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api.dependencies import _extract_token, get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AppError, NotFoundError
from app.core.security import create_access_token
from app.modules.auth.models import User
from app.modules.auth.oauth_providers import SUPPORTED_PROVIDERS, oauth
from app.modules.auth.schemas import UserRead
from app.modules.auth.service import get_or_create_user, revoke_token
from app.modules.workspace import members as workspace_members

router = APIRouter(prefix="/auth", tags=["auth"])

def _cookie_samesite() -> str:
    """Choose the SameSite policy for the auth cookie.

    Returns:
        str: `none` when cookies are secure (frontend on another site over HTTPS), else `lax`.
    """
    return "none" if settings.COOKIE_SECURE else "lax"


def _set_auth_cookie(response: RedirectResponse, token: str) -> None:
    """Attach the session cookie to a response.

    Args:
        response (RedirectResponse): Response being returned to the browser.
        token (str): JWT stored in an HttpOnly cookie whose lifetime matches the token's.
    """
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=_cookie_samesite(),
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )

def _require_auth_enabled() -> None:
    """Guard for the OAuth routes.

    Raises:
        NotFoundError: Sign-in is disabled (`AUTH_ENABLED` is false).
    """
    if not settings.AUTH_ENABLED:
        raise NotFoundError("Sign-in is disabled on this server")

@router.get("/{provider}/login")
async def login(provider: str, request: Request):
    """Start the OAuth flow by redirecting the browser to the provider.

    \f
    Args:
        provider (str): `google` or `github`.
        request (Request): Incoming request; stores the OAuth state in the session.
    Returns:
        RedirectResponse: Redirect to the provider's consent page.
    """
    _require_auth_enabled()
    if provider not in SUPPORTED_PROVIDERS:
        raise AppError(f"Unsupported provider: {provider}")

    client = oauth.create_client(provider)
    redirect_uri = f"{settings.OAUTH_REDIRECT_BASE_URL}/auth/{provider}/callback"
    return await client.authorize_redirect(request, redirect_uri)

@router.get("/{provider}/callback")
async def callback(provider: str, request: Request, db: Session = Depends(get_db)):
    """Finish the OAuth flow: sign the user in and send them back to the frontend.

    \f
    Args:
        provider (str): `google` or `github`.
        request (Request): Callback request carrying the authorization code.
        db (Session): DB session.
    Returns:
        RedirectResponse: To `<FRONTEND_URL>/app` with the auth cookie set, or to `/?auth_error=oauth_failed`.
    Raises:
        AppError: Unsupported provider, or a GitHub account without an accessible verified email.
    """
    _require_auth_enabled()
    if provider not in SUPPORTED_PROVIDERS:
        raise AppError(f"Unsupported provider: {provider}")

    frontend_base = settings.FRONTEND_URL.rstrip("/")
    client = oauth.create_client(provider)
    try:
        token = await client.authorize_access_token(request)
    except OAuthError:
        return RedirectResponse(url=f"{frontend_base}/?auth_error=oauth_failed")

    if provider == "google":
        userinfo = token.get("userinfo") or await client.userinfo(token=token)
        email = userinfo["email"]
        display_name = userinfo.get("name")
        avatar_url = userinfo.get("picture")
        provider_user_id = userinfo["sub"]
        email_verified = bool(userinfo.get("email_verified"))
    else:
        profile_resp = await client.get("user", token=token)
        profile = profile_resp.json()
        email = profile.get("email")
        email_verified = bool(email)
        if not email:
            # GitHub hides private emails from /user, so fall back to /user/emails and take the primary verified one.
            emails_resp = await client.get("user/emails", token=token)
            emails = emails_resp.json()
            verified = [e for e in emails if isinstance(e, dict) and e.get("verified")] if isinstance(emails, list) else []
            chosen = next((e for e in verified if e.get("primary")), None) or (verified[0] if verified else {})
            email = chosen.get("email")
            email_verified = bool(email)
        if not email:
            raise AppError("GitHub account has no accessible verified email")
        display_name = profile.get("name") or profile.get("login")
        avatar_url = profile.get("avatar_url")
        provider_user_id = str(profile["id"])

    user = get_or_create_user(
        db,
        email=email,
        email_verified=email_verified,
        display_name=display_name,
        avatar_url=avatar_url,
        provider=provider,
        provider_user_id=provider_user_id,
        access_token=token.get("access_token"),
    )

    # Invites are claimed only with a verified email; otherwise anyone could take over an invite by signing up with
    # someone else's address.
    if email_verified:
        workspace_members.accept_pending_invitations(db, user=user, email=email)

    access_token = create_access_token(str(user.id))
    response = RedirectResponse(url=f"{frontend_base}/app")
    _set_auth_cookie(response, access_token)
    return response

@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    """Sign out: revoke the current token and clear the cookie.

    \f
    Args:
        request (Request): Request holding the token (cookie or Bearer).
        response (Response): Response used to delete the cookie.
        db (Session): DB session.
    """
    if token := _extract_token(request):
        revoke_token(db, token)
    response.delete_cookie(
        "access_token",
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=_cookie_samesite(),
    )

@router.get("/me", response_model=UserRead)
async def me(current_user: User = Depends(get_current_user)):
    """Return the signed-in user.

    \f
    Args:
        current_user (User): Authenticated caller.
    Returns:
        User: Serialized as `UserRead`.
    """
    return current_user