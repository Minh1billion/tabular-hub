#!/usr/bin/env bash
# Renders the production .env from environment variables and prints it to stdout.
#
# Called by the "6. Deploy - Staging (VPS)" job in .github/workflows/ci-cd.yml, which maps
# GitHub secrets/variables to the environment variables read below. The .env on
# the VPS is fully overwritten on every deploy, so GitHub is the single source
# of truth. Errors go to stderr as GitHub Actions annotations.
set -euo pipefail

errors=0
fail() { echo "::error::$*" >&2; errors=1; }

# Values are written to a docker env_file, which interpolates $ and treats quotes,
# backslashes and # specially. Reject them instead of silently corrupting a secret.
emit() {
  local name="$1" value="$2"
  if [[ "$value" == *$'\n'* || "$value" == *$'\r'* ]] ||
     [[ "$value" =~ [\$\"\'\`\\#] ]] ||
     [[ "$value" =~ ^[[:space:]] || "$value" =~ [[:space:]]$ ]]; then
    fail "$name contains a character not allowed in .env (newline, \$, quotes, backtick, backslash, #, or leading/trailing space)"
    return
  fi
  printf '%s=%s\n' "$name" "$value"
}

# opt NAME DEFAULT: emit NAME from the environment, or DEFAULT when unset/empty.
opt() { emit "$1" "${!1:-$2}"; }

require() {
  local name
  for name in "$@"; do
    [[ -n "${!name:-}" ]] || fail "$name is not set"
  done
}

# require_group LABEL NAME...: all of NAME... must be set.
require_group() {
  local label="$1"; shift
  local name
  for name in "$@"; do
    [[ -n "${!name:-}" ]] || fail "$name is not set (required when $label)"
  done
}

is_bool() { [[ "${!1:-}" == "true" ]] || [[ "${!1:-}" == "false" ]]; }

# --- required ---------------------------------------------------------------
require POSTGRES_PASSWORD JWT_SECRET SESSION_SECRET MINIO_ROOT_PASSWORD \
        FRONTEND_URL API_URL STAGING_S3_PUBLIC_ENDPOINT_URL

FRONTEND_URL="${FRONTEND_URL:-}"; FRONTEND_URL="${FRONTEND_URL%/}"
API_URL="${API_URL:-}"; API_URL="${API_URL%/}"
STAGING_S3_PUBLIC_ENDPOINT_URL="${STAGING_S3_PUBLIC_ENDPOINT_URL:-}"
STAGING_S3_PUBLIC_ENDPOINT_URL="${STAGING_S3_PUBLIC_ENDPOINT_URL%/}"

for name in FRONTEND_URL API_URL STAGING_S3_PUBLIC_ENDPOINT_URL; do
  if [[ -n "${!name}" ]] && ! [[ "${!name}" =~ ^https://[^/]+$ ]]; then
    fail "$name must look like https://host (no path), got '${!name}'"
  fi
done

# POSTGRES_PASSWORD is embedded in DATABASE_URL, so it must be URL-safe.
[[ "${POSTGRES_PASSWORD:-}" =~ ^[A-Za-z0-9._~-]*$ ]] \
  || fail "POSTGRES_PASSWORD may only contain A-Z a-z 0-9 . _ ~ - (generate one with: openssl rand -hex 24)"

# --- feature flags ----------------------------------------------------------
AUTH_ENABLED="${AUTH_ENABLED:-true}"
is_bool AUTH_ENABLED || fail "AUTH_ENABLED must be true or false"
is_bool BILLING_ENABLED || fail "BILLING_ENABLED must be set to true or false (repository variable)"

if [[ "$AUTH_ENABLED" == "true" ]]; then
  if [[ -z "${GOOGLE_CLIENT_ID:-}${GOOGLE_CLIENT_SECRET:-}${OAUTH_GITHUB_CLIENT_ID:-}${OAUTH_GITHUB_CLIENT_SECRET:-}" ]]; then
    fail "AUTH_ENABLED=true needs at least one OAuth provider (Google or GitHub)"
  fi
  if [[ -n "${GOOGLE_CLIENT_ID:-}${GOOGLE_CLIENT_SECRET:-}" ]]; then
    require_group "Google OAuth is used" GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET
  fi
  if [[ -n "${OAUTH_GITHUB_CLIENT_ID:-}${OAUTH_GITHUB_CLIENT_SECRET:-}" ]]; then
    require_group "GitHub OAuth is used" OAUTH_GITHUB_CLIENT_ID OAUTH_GITHUB_CLIENT_SECRET
  fi
fi

if [[ "${BILLING_ENABLED:-}" == "true" ]]; then
  require_group "BILLING_ENABLED=true" STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET \
    STRIPE_PUBLISHABLE_KEY STRIPE_PRICE_ID_PRO STRIPE_PRICE_ID_TEAM
fi

if [[ -n "${SMTP_HOST:-}" ]]; then
  require_group "SMTP_HOST is set" SMTP_FROM_EMAIL
fi

[[ "$errors" -eq 0 ]] || exit 1

# --- derived values ---------------------------------------------------------
PG_USER="${POSTGRES_USER:-tm}"
PG_DB="${POSTGRES_DB:-tm}"
MINIO_USER="${MINIO_ROOT_USER:-tm-minio}"

# --- output -----------------------------------------------------------------
emit NODE_ENV production

emit POSTGRES_USER "$PG_USER"
emit POSTGRES_PASSWORD "$POSTGRES_PASSWORD"
emit POSTGRES_DB "$PG_DB"
emit DATABASE_URL "postgresql+psycopg2://${PG_USER}:${POSTGRES_PASSWORD}@db:5432/${PG_DB}"

emit JWT_SECRET "$JWT_SECRET"
emit JWT_ALGORITHM HS256
opt ACCESS_TOKEN_EXPIRE_MINUTES 10080
emit SESSION_SECRET "$SESSION_SECRET"
emit AUTH_ENABLED "$AUTH_ENABLED"

emit GOOGLE_CLIENT_ID "${GOOGLE_CLIENT_ID:-}"
emit GOOGLE_CLIENT_SECRET "${GOOGLE_CLIENT_SECRET:-}"
# GitHub forbids secret names starting with GITHUB_, hence the OAUTH_ prefix there.
emit GITHUB_CLIENT_ID "${OAUTH_GITHUB_CLIENT_ID:-}"
emit GITHUB_CLIENT_SECRET "${OAUTH_GITHUB_CLIENT_SECRET:-}"

emit FRONTEND_URL "$FRONTEND_URL"
emit OAUTH_REDIRECT_BASE_URL "$API_URL"
emit VITE_API_URL "$API_URL"
emit COOKIE_SECURE true

emit MINIO_ROOT_USER "$MINIO_USER"
emit MINIO_ROOT_PASSWORD "$MINIO_ROOT_PASSWORD"

emit ENGINE_BACKEND s3
emit ENGINE_STORAGE_ROOT .tm
emit ENGINE_S3_BUCKET_NAME tm-resources
emit ENGINE_S3_ROOT_PREFIX ""
emit ENGINE_S3_REGION us-east-1
emit ENGINE_S3_ENDPOINT_URL http://minio:9000
emit ENGINE_S3_ACCESS_KEY_ID "$MINIO_USER"
emit ENGINE_S3_SECRET_ACCESS_KEY "$MINIO_ROOT_PASSWORD"
emit ENGINE_S3_ALLOW_HTTP true
emit ENGINE_MAX_CACHED_GRAPHS 128
emit ENGINE_BUCKET_IDLE_TTL_SECONDS 10800

emit STAGING_S3_BUCKET_NAME tm-staging
emit STAGING_S3_REGION us-east-1
emit STAGING_S3_ENDPOINT_URL http://minio:9000
emit STAGING_S3_PUBLIC_ENDPOINT_URL "$STAGING_S3_PUBLIC_ENDPOINT_URL"
emit STAGING_S3_ACCESS_KEY_ID "$MINIO_USER"
emit STAGING_S3_SECRET_ACCESS_KEY "$MINIO_ROOT_PASSWORD"
emit STAGING_S3_ALLOW_HTTP true
emit STAGING_URL_TTL_SECONDS 900

emit REDIS_URL redis://redis:6379/0
emit RUN_QUEUE_STREAM runs:pending

opt WORKER_REPLICAS 2
opt WORKER_MEM_LIMIT 5g
opt WORKER_CPUS 3
opt WORKER_POLARS_THREADS 3
opt WORKER_RUN_MEMORY_CEILING_MB 3072
emit RUN_MEMORY_POLL_SECONDS 0.2
opt RUN_MAX_SECONDS 1800
opt RUN_MAX_ATTEMPTS 3
emit RUN_HEARTBEAT_INTERVAL_SECONDS 10
emit RUN_STALE_AFTER_SECONDS 90
emit RUN_CANCEL_GRACE_SECONDS 30
emit RUN_ISOLATION subprocess

emit BILLING_ENABLED "$BILLING_ENABLED"
emit STRIPE_SECRET_KEY "${STRIPE_SECRET_KEY:-}"
emit STRIPE_WEBHOOK_SECRET "${STRIPE_WEBHOOK_SECRET:-}"
emit STRIPE_PUBLISHABLE_KEY "${STRIPE_PUBLISHABLE_KEY:-}"
emit STRIPE_PRICE_ID_PRO "${STRIPE_PRICE_ID_PRO:-}"
emit STRIPE_PRICE_ID_TEAM "${STRIPE_PRICE_ID_TEAM:-}"
opt PAST_DUE_GRACE_DAYS 7
opt OVER_QUOTA_CLEANUP_DAYS 30

emit SMTP_HOST "${SMTP_HOST:-}"
opt SMTP_PORT 587
emit SMTP_USERNAME "${SMTP_USERNAME:-}"
emit SMTP_PASSWORD "${SMTP_PASSWORD:-}"
emit SMTP_FROM_EMAIL "${SMTP_FROM_EMAIL:-}"
opt SMTP_FROM_NAME "Tabular Hub"
opt SMTP_USE_STARTTLS true
opt SMTP_USE_SSL false
emit SMTP_TIMEOUT_SECONDS 10

opt INVITATION_TTL_DAYS 7

[[ "$errors" -eq 0 ]] || exit 1
