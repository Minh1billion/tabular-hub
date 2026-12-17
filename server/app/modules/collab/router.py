import asyncio
import logging
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool

from app.api.dependencies import resolve_workspace_access
from app.core.config import allowed_origins, settings
from app.core.database import SessionLocal
from app.core.exceptions import AppError
from app.core.security import decode_token_claims
from app.modules.auth.models import User
from app.modules.auth.service import get_or_create_local_user, is_token_revoked
from app.modules.collab.hub import CLOSE_REMOVED, Connection, hub

logger = logging.getLogger(__name__)

router = APIRouter(tags=["collab"])

# Application-defined WebSocket close codes (4000-4999 range).
CLOSE_UNAUTHORIZED = 4401
CLOSE_NOT_FOUND = 4404
CLOSE_IDLE = 4408

def _token_jti(token: str | None) -> str | None:
    """Read the token id from a JWT.

    Args:
        token (str | None): Encoded JWT from the cookie.
    Returns:
        str | None: `jti` claim, or None if the token is missing or invalid.
    """
    claims = decode_token_claims(token) if token else None
    return claims.get("jti") if claims else None

def _is_signed_out(jti: str | None) -> bool:
    """Check the token denylist from a worker thread (opens its own DB session).

    Args:
        jti (str | None): Token id.
    Returns:
        bool: True if the token was revoked; False when there is no jti.
    """
    if not jti:
        return False
    db = SessionLocal()
    try:
        return is_token_revoked(db, jti)
    finally:
        db.close()

def _resolve_user(db, token: str | None) -> User:
    """Authenticate a WebSocket client (same rules as `get_current_user`).

    Args:
        db (Session): DB session.
        token (str | None): JWT from the `access_token` cookie.
    Returns:
        User: Signed-in user, or the local user when auth is disabled.
    Raises:
        AppError: Missing, invalid, revoked token or unknown user.
    """
    if not settings.AUTH_ENABLED:
        return get_or_create_local_user(db)
    # Auth failures are plain AppErrors (status 400); _close_code maps them to CLOSE_UNAUTHORIZED.
    if not token:
        raise AppError("Not authenticated")
    claims = decode_token_claims(token)
    user_id = claims.get("sub") if claims else None
    if not user_id:
        raise AppError("Invalid or expired token")
    if (jti := claims.get("jti")) and is_token_revoked(db, jti):
        raise AppError("Session has been signed out")
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise AppError("User not found")
    return user

def _authorize(workspace_id: uuid.UUID, token: str | None) -> tuple[dict, int, bool]:
    """Authenticate the client and check workspace access (blocking; run in a thread).

    Args:
        workspace_id (uuid.UUID): Workspace to join.
        token (str | None): JWT from the cookie.
    Returns:
        tuple[dict, int, bool]: Public user info, current `spec_version`, and whether the user can edit.
    Raises:
        AppError: Authentication or access failure.
    """
    db = SessionLocal()
    try:
        user = _resolve_user(db, token)
        access = resolve_workspace_access(db, workspace_id, user.id)
        info = {
            "id": str(user.id),
            "email": user.email,
            "display_name": user.display_name,
            "avatar_url": user.avatar_url,
        }
        return info, access.workspace.spec_version, access.can_edit
    finally:
        db.close()

def _check_access(workspace_id: uuid.UUID, user_id: str) -> tuple[bool, bool]:
    """Re-check that a user still has access (blocking; run in a thread).

    Args:
        workspace_id (uuid.UUID): Workspace id.
        user_id (str): User id.
    Returns:
        tuple[bool, bool]: `(has_access, can_edit)`.
    """
    db = SessionLocal()
    try:
        access = resolve_workspace_access(db, workspace_id, uuid.UUID(user_id))
        return True, access.can_edit
    except AppError:
        return False, False
    finally:
        db.close()

def _close_code(error: AppError) -> int:
    """Pick the WebSocket close code for an auth/access failure.

    Args:
        error (AppError): Error raised by `_authorize`.
    Returns:
        int: 4401 unauthorized, 4403 removed/forbidden, 4404 not found; 4401 for anything else.
    """
    return {401: CLOSE_UNAUTHORIZED, 403: CLOSE_REMOVED, 404: CLOSE_NOT_FOUND}.get(error.status_code, CLOSE_UNAUTHORIZED)

async def _watch_access(conn: Connection) -> None:
    """Background loop that drops the connection if access was lost or the user signed out.

    Args:
        conn (Connection): Connection to monitor; its `can_edit` is refreshed on role changes.
    """
    while not conn.closed:
        await asyncio.sleep(settings.COLLAB_ACCESS_RECHECK_SECONDS)
        try:
            allowed, can_edit = await run_in_threadpool(_check_access, conn.workspace_id, conn.user["id"])
        except Exception:
            logger.exception("collab access recheck failed")
            continue
        if not allowed:
            await conn.send({"type": "kicked", "reason": "removed"})
            await conn.close(CLOSE_REMOVED, "removed")
            return
        if await run_in_threadpool(_is_signed_out, conn.jti):
            await conn.close(CLOSE_UNAUTHORIZED, "signed out")
            return
        conn.can_edit = can_edit

@router.websocket("/ws/workspaces/{workspace_id}")
async def collab_socket(websocket: WebSocket, workspace_id: uuid.UUID):
    """WebSocket endpoint for realtime collaboration on a workspace (presence, locks, spec updates).

    Args:
        websocket (WebSocket): Incoming socket; the JWT is read from its cookies.
        workspace_id (uuid.UUID): Workspace to join.
    """
    origin = websocket.headers.get("origin")
    # Browsers do not apply CORS to WebSockets, so the Origin header is checked here (cross-site hijacking guard).
    if origin is not None and origin not in allowed_origins():
        await websocket.close(code=CLOSE_REMOVED)
        return

    # Accept first so auth failures can be reported with an application close code and reason.
    await websocket.accept()

    try:
        user, spec_version, can_edit = await run_in_threadpool(_authorize, workspace_id, websocket.cookies.get("access_token"))
    except AppError as error:
        await websocket.close(code=_close_code(error), reason=error.detail)
        return

    conn = Connection(websocket, workspace_id, user, can_edit=can_edit)
    conn.jti = _token_jti(websocket.cookies.get("access_token"))
    watcher: asyncio.Task | None = None
    try:
        await hub.join(conn)
        state = await hub.state(workspace_id)
        await conn.send(
            {
                "type": "hello",
                "conn_id": conn.id,
                "user": user,
                "spec_version": spec_version,
                "heartbeat_seconds": settings.COLLAB_HEARTBEAT_SECONDS,
                "lock_ttl_seconds": settings.COLLAB_LOCK_TTL_SECONDS,
                **state,
            }
        )
        watcher = asyncio.create_task(_watch_access(conn))
        while not conn.closed:
            try:
                # Clients must heartbeat more often than the presence TTL, otherwise the connection counts as dead.
                raw = await asyncio.wait_for(websocket.receive_text(), timeout=settings.COLLAB_PRESENCE_TTL_SECONDS)
            except asyncio.TimeoutError:
                await conn.close(CLOSE_IDLE, "heartbeat timeout")
                break
            await hub.handle(conn, raw)
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception:
        logger.exception("collab connection crashed")
    finally:
        if watcher is not None:
            watcher.cancel()
        await hub.leave(conn)
        await conn.close(1000)
