from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    """Application settings read from environment variables or `.env`; unknown keys are ignored."""
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str
    JWT_SECRET: str
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7
    SESSION_SECRET: str

    AUTH_ENABLED: bool = True
    LOCAL_USER_EMAIL: str = "local@tabular-hub.local"
    LOCAL_USER_NAME: str = "Local user"

    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""

    OAUTH_REDIRECT_BASE_URL: str
    FRONTEND_URL: str
    COOKIE_SECURE: bool = False

    ENGINE_BACKEND: str = "s3"
    ENGINE_STORAGE_ROOT: str = ".tm"
    ENGINE_S3_BUCKET_NAME: str | None = "tm-resources"
    ENGINE_S3_ROOT_PREFIX: str = ""
    ENGINE_S3_REGION: str = "us-east-1"
    ENGINE_S3_ENDPOINT_URL: str | None = None
    ENGINE_S3_ACCESS_KEY_ID: str | None = None
    ENGINE_S3_SECRET_ACCESS_KEY: str | None = None
    ENGINE_S3_ALLOW_HTTP: bool = True
    ENGINE_MAX_CACHED_GRAPHS: int = 128
    ENGINE_BUCKET_IDLE_TTL_SECONDS: int | None = None
    ENGINE_CLEANUP_INTERVAL_SECONDS: int = 3600
    ENGINE_CLEANUP_MIN_AGE_SECONDS: int = 86400

    RUN_PROGRESS_PERSIST_MIN_INTERVAL_SECONDS: float = 2.0
    RUN_PROGRESS_PERSIST_MIN_PERCENT: float = 5.0

    PAST_DUE_GRACE_DAYS: int = 7
    OVER_QUOTA_CLEANUP_DAYS: int = 30

    RUN_MAX_SECONDS: int = 1800
    RUN_MAX_ATTEMPTS: int = 3
    RUN_REQUEUE_GRACE_SECONDS: int = 60
    RUN_ENQUEUE_MARKER_TTL_SECONDS: int = 86400
    RUN_HEARTBEAT_INTERVAL_SECONDS: float = 10.0
    RUN_STALE_AFTER_SECONDS: int = 90
    RUN_CANCEL_GRACE_SECONDS: float = 30.0
    RUN_COMMIT_GRACE_SECONDS: float = 120.0
    RUN_ISOLATION: str = "subprocess"
    RUN_MEMORY_CEILING_MB: int = 0
    RUN_MEMORY_POLL_SECONDS: float = 0.2
    RUN_MEMORY_BREACH_POLLS: int = 3
    RUN_SPILL_ENABLED: bool = True
    RUN_SPILL_MEMORY_FRACTION: float = 0.5
    RUN_SPILL_CEILING_MB: int = 0

    STAGING_S3_BUCKET_NAME: str = "tm-staging"
    STAGING_S3_REGION: str = "us-east-1"
    STAGING_S3_ENDPOINT_URL: str | None = None
    STAGING_S3_PUBLIC_ENDPOINT_URL: str | None = None
    STAGING_S3_ACCESS_KEY_ID: str | None = None
    STAGING_S3_SECRET_ACCESS_KEY: str | None = None
    STAGING_S3_ALLOW_HTTP: bool = True
    STAGING_S3_EXPECTED_BUCKET_OWNER: str | None = None
    STAGING_URL_TTL_SECONDS: int = 900
    PENDING_UPLOAD_TTL_SECONDS: int = 3600

    REDIS_URL: str = "redis://localhost:6379/0"
    RUN_QUEUE_STREAM: str = "runs:pending"

    COLLAB_PRESENCE_TTL_SECONDS: int = 30
    COLLAB_HEARTBEAT_SECONDS: int = 10
    COLLAB_LOCK_TTL_SECONDS: int = 30

    DB_POOL_SIZE: int = 20
    DB_MAX_OVERFLOW: int = 20
    DB_POOL_TIMEOUT_SECONDS: float = 5.0
    DB_POOL_RECYCLE_SECONDS: int = 1800

    WORKSPACE_TOUCH_MIN_INTERVAL_SECONDS: int = 60
    COLLAB_SYNC_INTERVAL_SECONDS: float = 5.0
    COLLAB_ACCESS_RECHECK_SECONDS: float = 15.0
    COLLAB_MAX_LOCKS_PER_CONNECTION: int = 200

    BILLING_ENABLED: bool = True

    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    STRIPE_PUBLISHABLE_KEY: str = ""
    STRIPE_PRICE_ID_PRO: str = ""
    STRIPE_PRICE_ID_TEAM: str = ""

    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USERNAME: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM_EMAIL: str | None = None
    SMTP_FROM_NAME: str = "Tabular Hub"
    SMTP_USE_STARTTLS: bool = True  # Deprecated and ignored: plaintext SMTP is no longer allowed, STARTTLS is always used unless SMTP_USE_SSL is set.
    SMTP_USE_SSL: bool = False
    SMTP_TIMEOUT_SECONDS: int = 10

    INVITATION_TTL_DAYS: int = 7


settings = Settings()

def allowed_origins() -> list[str]:
    # Local dev servers are always allowed in addition to FRONTEND_URL.
    """Build the CORS allow-list.

    Returns:
        list[str]: `FRONTEND_URL` plus local dev origins, de-duplicated.
    """
    return list({
        settings.FRONTEND_URL,
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    })