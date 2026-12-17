from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.modules.auth.router import router as auth_router
from app.modules.billing.router import router as billing_router
from app.modules.nodes.router import router as nodes_router
from app.modules.resources.router import router as resources_router, staging_router
from app.modules.collab.router import router as collab_router
from app.api.features import router as features_router
from app.modules.run.router import router as run_router
from app.modules.workspace.router import router as workspace_router
from app.core.config import allowed_origins, settings
from app.core.engine import engine_lifespan
from app.core.exceptions import register_exception_handlers

app = FastAPI(title="Tabular Manner App", lifespan=engine_lifespan)

# Signed session cookie needed by the OAuth login handshake (state).
app.add_middleware(SessionMiddleware, secret_key=settings.SESSION_SECRET)

_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _request_origin(request: Request) -> str | None:
    """Work out where a browser request came from.

    Args:
        request (Request): Incoming request.
    Returns:
        str | None: `Origin` header, else `scheme://host` from `Referer`; None if neither is usable.
    """
    origin = request.headers.get("origin")
    if origin:
        return origin
    referer = request.headers.get("referer")
    if referer:
        parts = urlsplit(referer)
        if parts.scheme and parts.netloc:
            return f"{parts.scheme}://{parts.netloc}"
    return None


@app.middleware("http")
async def reject_cross_origin_cookie_writes(request: Request, call_next):
    # Only cookie-authenticated writes are checked: Bearer-token clients are not CSRF-prone, and requests with no
    # Origin/Referer (non-browser) pass.
    """CSRF guard: block state-changing requests authenticated only by cookie from foreign origins.

    Args:
        request (Request): Incoming request.
        call_next (Callable): Next handler in the middleware chain.
    Returns:
        Response: 403 JSON if blocked, otherwise the downstream response.
    """
    if (
        request.method not in _SAFE_METHODS
        and request.cookies.get("access_token")
        and "authorization" not in request.headers
    ):
        origin = _request_origin(request)
        if origin is not None and origin not in allowed_origins():
            return JSONResponse(status_code=403, content={"detail": "Cross-origin request blocked"})
    return await call_next(request)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

app.include_router(features_router)
app.include_router(auth_router)
if settings.BILLING_ENABLED:
    app.include_router(billing_router)
app.include_router(workspace_router)
app.include_router(collab_router)
app.include_router(run_router)
app.include_router(nodes_router)
app.include_router(resources_router)
app.include_router(staging_router)

@app.get("/health")
def health():
    """Liveness probe used by Docker/CI smoke tests.

    \f
    Returns:
        dict: `{"status": "ok"}`.
    """
    return {"status": "ok"}