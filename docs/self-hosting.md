# Self-hosting

Self-hosting runs the same code as the [hosted service](https://app.tabular.duckdns.org/). The SaaS modules (sign-in, payments, email and storage) are yours to configure and operate. Nothing is provided for you, and sign-in and payments can be switched off.

See the [README](../README.md) for what the application does and how it is built.

## Contents

- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Payments](#payments)
- [Running without sign-in or billing](#running-without-sign-in-or-billing)
- [Production](#production)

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
| Workers | `WORKER_REPLICAS`, `WORKER_MEM_LIMIT`, `WORKER_CPUS`, `RUN_MAX_SECONDS`, `RUN_MAX_ATTEMPTS`, `RUN_MEMORY_CEILING_MB` |
| Billing | `STRIPE_*`, `PAST_DUE_GRACE_DAYS`, `OVER_QUOTA_CLEANUP_DAYS` |
| Email | `SMTP_*`, `INVITATION_TTL_DAYS`. Optional: without SMTP, invitations are created but no email is sent |

Memory per run is capped by the plan and, when set, by `RUN_MEMORY_CEILING_MB`. With `BILLING_ENABLED=false` the cap is the memory of the machine instead.

## Payments

Plan limits are defined in `PLAN_LIMITS` in [`server/app/billing/plans.py`](../server/app/billing/plans.py), and Pro and Team are tied to Stripe prices.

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
| Concurrent runs | The number of CPU cores |
| Dataset size, total storage and export size | The size of the server's disk |
| Workspaces | Unlimited |

Worker containers are still sized by `WORKER_MEM_LIMIT`, `WORKER_CPUS` and `WORKER_REPLICAS`, so raise them to give runs more of the machine.

With `AUTH_ENABLED=false`, anyone who can reach the API can read and change everything. Keep the instance on a trusted network, or put it behind a VPN or an authenticating reverse proxy.

## Production

1. Point three DNS names at your server: the app (`FRONTEND_URL`), the API (`OAUTH_REDIRECT_BASE_URL`) and the upload endpoint (`STAGING_S3_PUBLIC_ENDPOINT_URL`). Caddy obtains certificates automatically.
2. In `.env`, set `NODE_ENV=production`, `COOKIE_SECURE=true`, strong secrets and MinIO credentials, and `VITE_API_URL` to your API URL. The client reads it at build time.
3. Start the stack:

```bash
docker compose --profile production up -d --build
```

To deploy prebuilt images instead, the [CI/CD workflow](../.github/workflows/ci-cd.yml) builds and pushes them to Docker Hub from `main` (secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`, variable `VITE_API_URL`), and [`deploy/deploy.sh`](../deploy/deploy.sh) pulls and restarts them on the server. [`deploy/bootstrap-vps.sh`](../deploy/bootstrap-vps.sh) prepares a fresh Ubuntu VPS (Docker, a deploy user, firewall).

Scale out workers with `WORKER_REPLICAS`, and size them with `WORKER_MEM_LIMIT` and `WORKER_CPUS`.
