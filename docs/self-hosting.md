# Self-hosting

Self-hosting runs the same code as the [hosted service](https://tabular.site/). The SaaS modules (sign-in, payments, email and storage) are yours to configure and operate. Nothing is provided for you, and sign-in and payments can be switched off.

See the [README](../README.md) for what the application does and how it is built.

## Contents

- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Payments](#payments)
- [Running without sign-in or billing](#running-without-sign-in-or-billing)
- [Production](#production)
- [Search engine indexing](#search-engine-indexing)

**Requirements:** Docker with Compose v2, and at least one OAuth app (Google or GitHub) unless `AUTH_ENABLED=false`. Stripe and SMTP are optional.

## Quick start

```bash
git clone https://github.com/Minh1billion/tabular-hub
cd tabular-hub
cp .env.example .env        # add your OAuth credentials, or set AUTH_ENABLED=false
docker compose --profile development up -d --build
```

| Service | URL |
| --- | --- |
| App | http://localhost:5173 |
| API (`/health`) | http://localhost:8000 |
| MinIO console | http://localhost:9001 |

Database migrations run on startup and the storage buckets are created automatically. Register the OAuth callbacks `http://localhost:8000/auth/google/callback` and `http://localhost:8000/auth/github/callback` with your providers. This is not needed when `AUTH_ENABLED=false`.

## Configuration

All settings live in `.env` (see [`.env.example`](../.env.example)).

| Area | Variables |
| --- | --- |
| Feature flags | `AUTH_ENABLED`, `BILLING_ENABLED` (both default to `true`) |
| Auth | `JWT_SECRET`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `OAUTH_REDIRECT_BASE_URL`, `FRONTEND_URL`, `COOKIE_SECURE` |
| Storage | `DATABASE_URL`, `REDIS_URL`, `ENGINE_S3_*` (datasets), `STAGING_S3_*` (uploads and exports) |
| Workers | `WORKER_REPLICAS`, `WORKER_MEM_LIMIT`, `WORKER_CPUS`, `RUN_MAX_SECONDS`, `RUN_MAX_ATTEMPTS`, `RUN_MEMORY_CEILING_MB`, `RUN_SPILL_ENABLED`, `RUN_SPILL_MEMORY_FRACTION`, `RUN_SPILL_CEILING_MB` |
| Billing | `STRIPE_*`, `PAST_DUE_GRACE_DAYS`, `OVER_QUOTA_CLEANUP_DAYS` |
| Email | `SMTP_*`, `INVITATION_TTL_DAYS`. Optional: without SMTP, invitations are created but no email is sent |

Memory per run is capped by the plan and, when set, by `RUN_MEMORY_CEILING_MB`. With `BILLING_ENABLED=false` the cap is the memory of the machine instead.

A run that needs more memory than that does not have to be killed. With `RUN_SPILL_ENABLED=true` (the default) Polars starts spilling sorts, group-bys, joins and window functions to disk once the run uses `RUN_SPILL_MEMORY_FRACTION` (default 0.5) of its memory limit. Spilling is slower than working in memory. The amount a run may spill is capped by the plan and, when set, by `RUN_SPILL_CEILING_MB`; a run over it fails with `SpillLimitExceeded`. Spill files live in `.spill/<run id>/` under `ENGINE_STORAGE_ROOT` (the `tm_storage` volume) and are removed when the run ends. Several runs can spill at the same time, so the volume needs room for the sum of the limits of the runs your workers can start. A run can still be killed for memory: Polars goes somewhat over its budget, and a few steps, such as dropping duplicates without `low_memory`, do not spill.

## Payments

Plan limits are defined in `PLAN_LIMITS` in [`server/app/modules/billing/plans.py`](../server/app/modules/billing/plans.py), and Pro and Team are tied to Stripe prices.

**With Stripe:**

1. Create two recurring prices in Stripe and set `STRIPE_PRICE_ID_PRO` and `STRIPE_PRICE_ID_TEAM`, plus `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`.
2. Add a webhook endpoint at `<OAUTH_REDIRECT_BASE_URL>/billing/webhook/stripe` and set `STRIPE_WEBHOOK_SECRET`. Subscribe it to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed` and `invoice.paid`.
3. Enable the Stripe customer portal so users can manage their billing.

For local testing, `./dev.sh` starts the stack and forwards Stripe events with the Stripe CLI. It requires `STRIPE_SECRET_KEY`.

**Without Stripe:** leave the `STRIPE_*` variables empty. The app still starts, and every account stays on the Free limits. The billing page will not work. To change the limits, edit `PLAN_LIMITS["free"]`.

## Running without sign-in or billing

Both modules are on by default and can be turned off independently in `.env`.

| Flag | When `false` |
| --- | --- |
| `AUTH_ENABLED` | No sign-in. Every request is served as one built-in local user (`LOCAL_USER_EMAIL`, `LOCAL_USER_NAME`), the OAuth routes return 404, and sharing is hidden. |
| `BILLING_ENABLED` | No plans, quotas or Stripe. The billing page and `/billing` routes are gone, and limits come from the machine instead. |

With billing off, the limits are:

| Limit | Value |
| --- | --- |
| Memory per run | The container or host memory, capped by `RUN_MEMORY_CEILING_MB` when set |
| Disk spill per run | The size of the server's disk, capped by `RUN_SPILL_CEILING_MB` when set |
| Concurrent runs | The number of CPU cores |
| Dataset size, total storage and export size | The size of the server's disk |
| Workspaces | Unlimited |

Worker containers are still sized by `WORKER_MEM_LIMIT`, `WORKER_CPUS` and `WORKER_REPLICAS`, so raise them to give runs more of the machine.

With `AUTH_ENABLED=false`, anyone who can reach the API can read and change everything. Keep the instance on a trusted network, or put it behind a VPN or an authenticating reverse proxy.

## Production

1. Point three DNS names at your server: the app (`FRONTEND_URL`), the API (`OAUTH_REDIRECT_BASE_URL`) and the upload endpoint (`STAGING_S3_PUBLIC_ENDPOINT_URL`). Caddy obtains certificates automatically.
2. In `.env` (when not using the GitHub Actions deploy below), set `NODE_ENV=production`, `COOKIE_SECURE=true`, strong secrets and MinIO credentials, and `VITE_API_URL` to your API URL. The client reads it at build time.
3. Start the stack:

```bash
docker compose --profile production up -d --build
```

### Deploy with GitHub Actions

The [CI/CD workflow](../.github/workflows/ci-cd.yml) builds and pushes images to Docker Hub from `main`, then deploys them to your VPS over SSH. GitHub is the single source of truth: on every deploy, [`deploy/render-env.sh`](../deploy/render-env.sh) renders the complete `.env` from the secrets and variables below and overwrites the one on the server. Do not edit `.env` on the VPS by hand, because the next deploy replaces it.

[`deploy/bootstrap-vps.sh`](../deploy/bootstrap-vps.sh) prepares a fresh Ubuntu VPS (Docker, a deploy user, firewall). `deploy/deploy.sh` pulls and restarts the stack.

Create a GitHub Environment named `production`, then add the following. Docker Hub values and `VITE_API_URL` are also read by the build job, which does not use the environment, so set those four at repository level (Settings > Secrets and variables > Actions). Put everything else in the `production` environment.

**Secrets**

| Name | Required | Notes |
| --- | --- | --- |
| `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` | yes | repository level |
| `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` | yes | `VPS_PORT` (default 22) and `VPS_KNOWN_HOSTS` are optional |
| `POSTGRES_PASSWORD` | yes | only `A-Z a-z 0-9 . _ ~ -`, because it is embedded in `DATABASE_URL`. Use `openssl rand -hex 24` |
| `JWT_SECRET`, `SESSION_SECRET` | yes | use `openssl rand -hex 32` |
| `MINIO_ROOT_PASSWORD` | yes | also used as the S3 secret key for datasets and uploads |
| `GOOGLE_CLIENT_SECRET` | with Google login | |
| `OAUTH_GITHUB_CLIENT_SECRET` | with GitHub login | written to `GITHUB_CLIENT_SECRET` in `.env`. GitHub does not allow secret names starting with `GITHUB_` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | if `BILLING_ENABLED=true` | |
| `SMTP_PASSWORD` | optional | |

**Variables**

| Name | Required | Notes |
| --- | --- | --- |
| `VITE_API_URL` | yes | API URL, e.g. `https://api.example.com`. Repository level, baked into the client at build time, also used as `OAUTH_REDIRECT_BASE_URL` |
| `VITE_SITE_URL` | no | Public client URL. Repository level, baked in at build time. Leave unset to keep the site out of search engines, see [Search engine indexing](#search-engine-indexing) |
| `FRONTEND_URL` | yes | e.g. `https://app.example.com` |
| `STAGING_S3_PUBLIC_ENDPOINT_URL` | yes | e.g. `https://s3.example.com` |
| `BILLING_ENABLED` | yes | `true` or `false`, with no default so it is never switched by accident |
| `AUTH_ENABLED` | no | defaults to `true`. With `true`, at least one OAuth provider is required |
| `GOOGLE_CLIENT_ID`, `OAUTH_GITHUB_CLIENT_ID` | with that provider | |
| `STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRICE_ID_PRO`, `STRIPE_PRICE_ID_TEAM` | if `BILLING_ENABLED=true` | |
| `SMTP_HOST`, `SMTP_FROM_EMAIL` | optional | without `SMTP_HOST`, invitations are created but no email is sent. Also `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_FROM_NAME`, `SMTP_USE_STARTTLS`, `SMTP_USE_SSL` |
| `VPS_DEPLOY_PATH` | no | defaults to `/opt/tabular-hub` |
| `POSTGRES_USER`, `POSTGRES_DB`, `MINIO_ROOT_USER` | no | default `tm`, `tm`, `tm-minio` |
| `WORKER_REPLICAS`, `WORKER_MEM_LIMIT`, `WORKER_CPUS`, `WORKER_POLARS_THREADS`, `WORKER_RUN_MEMORY_CEILING_MB`, `WORKER_RUN_SPILL_CEILING_MB`, `RUN_MAX_SECONDS`, `RUN_MAX_ATTEMPTS`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `PAST_DUE_GRACE_DAYS`, `OVER_QUOTA_CLEANUP_DAYS`, `INVITATION_TTL_DAYS` | no | defaults match `.env.example` |

These values are always set by the workflow and cannot be overridden: `NODE_ENV=production`, `COOKIE_SECURE=true`, the internal Postgres, Redis and MinIO addresses, and `DATABASE_URL` and the S3 credentials (derived from the values above). Values must not contain `$`, quotes, backticks, backslashes or `#`; the deploy fails with a clear error if they do.

Scale out workers with `WORKER_REPLICAS`, and size them with `WORKER_MEM_LIMIT` and `WORKER_CPUS`.

## Search engine indexing

A self-hosted instance is private by default. When `VITE_SITE_URL` is empty, the client is built with `noindex, nofollow` and a `robots.txt` that disallows everything, so crawlers stay away.

To make the landing page discoverable, set `VITE_SITE_URL` to your public client URL (for example `https://app.example.com`, no trailing slash) and rebuild the client image. The build then adds the canonical link, Open Graph and Twitter tags, JSON-LD, `robots.txt` and `sitemap.xml`. The sign-in-only routes (`/app`, `/billing`) stay out of the index either way.

With Docker Compose, put the value in `.env`. With GitHub Actions, add it as a repository variable (Settings > Secrets and variables > Actions > Variables), since the build job does not read the `production` environment.
