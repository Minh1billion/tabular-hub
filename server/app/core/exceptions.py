from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

class AppError(Exception):
    """Base class for expected errors; rendered as JSON `{detail, code?, **extra}` with `status_code`."""
    status_code = 400
    code: str | None = None

    def __init__(self, detail: str, **extra):
        """Args:
            detail (str): Human-readable message returned to the client.
            **extra (Any): Additional JSON fields merged into the response body.
        """
        self.detail = detail
        self.extra = extra
        super().__init__(detail)

class NotFoundError(AppError):
    """404: the requested entity does not exist (or is hidden from the caller)."""
    status_code = 404

class UnauthorizedError(AppError):
    """401: missing, invalid or revoked credentials."""
    status_code = 401

class ForbiddenError(AppError):
    """403: authenticated but not allowed to perform the action."""
    status_code = 403

class ConflictError(AppError):
    """409: the request conflicts with the current state (duplicates, already a member...)."""
    status_code = 409

class SpecConflictError(ConflictError):
    """409: the pipeline spec was changed by someone else since the client loaded it."""
    code = "spec_version_conflict"

class ElementLockedError(AppError):
    """423: the node/element is locked by another collaborator."""
    status_code = 423
    code = "element_locked"

class ServiceUnavailableError(AppError):
    """503: a dependency (Redis, engine...) is temporarily unavailable."""
    status_code = 503

class PayloadTooLargeError(AppError):
    """413: request or stored data exceeds a size limit."""
    status_code = 413

class FileTooLargeError(PayloadTooLargeError):
    """413: a single uploaded file exceeds the plan's per-file limit."""
    code = "file_too_large"

class StorageLimitExceededError(PayloadTooLargeError):
    """413: the upload would push the owner past their plan's total storage."""
    code = "storage_limit_exceeded"

class PlanLimitExceededError(AppError):
    """402: the owner's plan does not allow this action."""
    status_code = 402

class WorkspaceLimitExceededError(PlanLimitExceededError):
    """402: the owner already has the maximum number of workspaces for their plan."""
    code = "workspace_limit_exceeded"

class OverQuotaReadOnlyError(AppError):
    """403: the owner is over quota after a downgrade, so writes are blocked (read-only)."""
    status_code = 403
    code = "over_quota_read_only"

class ActiveRunLimitExceededError(AppError):
    """429: too many concurrent runs for this plan/workspace."""
    status_code = 429
    code = "active_run_limit_exceeded"

def register_exception_handlers(app: FastAPI) -> None:
    """Install the JSON error handlers on the app.

    Args:
        app (FastAPI): Application to register handlers on.
    """
    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError):
        """Render any `AppError` as JSON.

        Args:
            request (Request): Incoming request (unused).
            exc (AppError): Raised error carrying status, detail, optional code and extras.
        Returns:
            JSONResponse: Body `{detail, code?, **extra}` with the error's status code.
        """
        content = {"detail": exc.detail, **exc.extra}
        if exc.code:
            content["code"] = exc.code
        return JSONResponse(status_code=exc.status_code, content=content)

    @app.exception_handler(PoolTimeoutError)
    async def pool_timeout_handler(request: Request, exc: PoolTimeoutError):
        """Turn DB pool exhaustion into a retryable 503 instead of a 500.

        Args:
            request (Request): Incoming request (unused).
            exc (PoolTimeoutError): SQLAlchemy error raised when no pooled connection is free in time.
        Returns:
            JSONResponse: 503 with code `server_busy` and `Retry-After: 1`.
        """
        return JSONResponse(
            status_code=503,
            content={"detail": "Server is busy, try again shortly", "code": "server_busy"},
            headers={"Retry-After": "1"},
        )
