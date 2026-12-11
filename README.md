![Tabular Hub](logo.svg)

# Tabular Hub

**Visual data workflows for tabular data. Use the hosted service, or run it on your own infrastructure.**

🚀 **Open the app:** [tabular.site](https://tabular.site/)\
📖 **Documentation:** [minh1billion.github.io/tabular-manner](https://minh1billion.github.io/tabular-manner/)\
🐳 **Self-hosting:** [docs/self-hosting.md](https://github.com/Minh1billion/tabular-hub/blob/main/docs/self-hosting.md)\
📦 **Core library:** [Minh1billion/tabular-manner](https://github.com/Minh1billion/tabular-manner)

![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)

Tabular Hub is a SaaS web app for filtering, joining, cleaning and reshaping tabular data without writing code. Build a workflow on a canvas, run it in the background, follow it live, and keep a full history of every run. It is built on [Tabular Manner](https://github.com/Minh1billion/tabular-manner), the open-source engine that compiles a workflow into a Polars query.

The application is available as a hosted service at **[tabular.site](https://tabular.site/)**. Both repositories are public and MIT licensed, so you can also [self-host](docs/self-hosting.md) your own copy.

## Contents

- [Demo](#demo)
- [Highlights](#highlights)
- [How it works](#how-it-works)
- [Plans and limits](#plans-and-limits)
- [Architecture](#architecture)
- [Deployment](#deployment)
- [Repository layout](#repository-layout)
- [Support](#support)
- [License](#license)

## Demo

[Temporary Content](https://github.com/user-attachments/assets/1428632f-c660-4cb6-8615-61721a28e390)

An 90-second walkthrough: upload `orders` and `customers`, join them on a canvas, total revenue by region, run it, then share the workspace.

## Highlights

- **Visual canvas.** Drag steps onto a canvas and connect them: filter, derive, join, aggregate, sort and more. Branch a flow or merge sources, no code required.
- **Background runs.** Validate before you run, follow progress node by node in real time, cancel at any point, and review every past run with its event timeline.
- **Custom nodes.** Define reusable transform steps with sandboxed expressions. No arbitrary code runs on shared infrastructure.
- **Your data.** Upload CSV, Parquet, Arrow or JSON, preview it in the browser, and export results when you are done.
- **Collaboration.** Invite people to a workspace by email as editors or viewers. Everyone sees who else is present, and steps being edited are locked for others.
- **Isolated workspaces.** Each workspace keeps its own datasets, custom nodes and run history.
- **Sign in with Google or GitHub.** There are no passwords to manage.

## How it works

1. **Sign in** and create a workspace for your project.
2. **Bring in a dataset** by uploading a file. Large files are handled in the background.
3. **Design a workflow** on the canvas from built-in or custom steps, and validate it.
4. **Run it.** The request is queued and picked up by a worker, so the canvas stays responsive.
5. **Review and export.** The output is stored as a dataset you can preview, export and download.

### Node states on the canvas

Every step on the canvas is a tile that changes as you work with it. The diagram follows one tile from idle to its settings panel, then shows what you can do with it, which badges point to trouble, and what teammates and viewers see.

![Node states](docs/images/tabular-hub-5-node-states.svg)

A first click selects a node and a second click opens its settings. Selecting a node also takes it for you, so teammates see it as locked until you let go.

### Collaboration

The owner invites people by email and gives each one a role: **Member** ("Can edit") or **Viewer** ("Can view"). Roles can be changed at any time.

| Action | Owner | Member | Viewer |
| --- | :---: | :---: | :---: |
| Open the workspace, view the workflow, preview datasets | ✓ | ✓ | ✓ |
| Validate a workflow, view run history and live progress | ✓ | ✓ | ✓ |
| Edit the workflow, manage custom steps | ✓ | ✓ | |
| Upload, delete and export datasets | ✓ | ✓ | |
| Run and cancel workflows | ✓ | ✓ | |
| Rename or delete the workspace, manage members and invitations | ✓ | | |

Everyone with the workspace open sees who else is present. Steps being edited are locked for others, and viewers cannot take locks. Saving a workflow that is older than the latest saved version is rejected, so nobody silently overwrites someone else's work.

## Plans and limits

| | Free | Pro | Team |
| --- | --- | --- | --- |
| **Price** (test pricing) | $0 | $1.00 / month | $1.50 / month |
| Workspaces | 5 | 20 | 100 |
| Max size per dataset | 100 MB | 1 GB | 2 GB |
| Total storage | 1 GB | 50 GB | 500 GB |
| Concurrent runs | 2 | 4 | 8 |
| Memory per run | 1 GB | 2 GB | 3 GB |
| Max export size | 200 MB | 2 GB | 5 GB |

Subscriptions are billed through Stripe. Upgrades apply immediately, and the billing page shows current usage against your limits.

- Limits follow the plan of the **workspace owner**. Members of a shared workspace are covered by the owner's plan.
- A failed payment (`past_due`) keeps the plan's limits for a grace period (`PAST_DUE_GRACE_DAYS`, 7 days by default). After that, Free limits apply until payment succeeds.
- Data is never deleted automatically. If a downgrade leaves an account over its limits, the owner has `OVER_QUOTA_CLEANUP_DAYS` (30 by default) to get back under them. After that the owner's workspaces become **read-only**: uploads, runs and edits are refused, while viewing, exporting, cancelling runs and deleting data stay available.

### Trying the paid plans

The listed prices are for testing, and the hosted service currently runs against Stripe's **sandbox**, so no real money is charged. To try an upgrade, open the billing page, choose Pro or Team, and enter these test card details at checkout:

| Field | Value |
| --- | --- |
| Card number | `4242 4242 4242 4242` |
| Expiry | Any future date |
| CVC | Any 3 digits |
| Name, postal code | Any |

## Architecture

![System overview](docs/images/tabular-hub-1-system-overview.svg)

| Component | Role |
| --- | --- |
| Client | React, TypeScript and Vite, served by nginx |
| API | FastAPI over REST, Server-Sent Events and WebSocket. Stateless, so replicas can be added |
| Worker | Separate process on the same code base (`python -m app.worker.main`). Runs one workflow at a time, in an isolated subprocess |
| Engine | [Tabular Manner](https://github.com/Minh1billion/tabular-manner) stores datasets and executes workflows |
| PostgreSQL | Users, subscriptions, workspaces, workflows (`workspaces.spec`), runs and run events |
| Redis | Run queue (Redis Streams), cancellation flags, live events, presence and edit locks |
| MinIO / S3 | Datasets (one bucket per workspace) and uploads and exports in transit |
| Caddy | TLS and routing for the three public hostnames |

### Runs and workers

Submitting a run or an import returns immediately with a `pending` status. A worker claims the job from the queue, runs it, and reports progress. Add workers to scale out; if one stops, another takes over its job.

![Scaling workers](docs/images/tabular-hub-2-scaling-workers.svg)

Every run, import and export ends as `completed`, `failed` or `cancelled`. A run fails if it exceeds its time limit (`RUN_MAX_SECONDS`, 30 minutes by default), exceeds its plan's memory limit, or runs out of attempts (`RUN_MAX_ATTEMPTS`, 3 by default). A cancellation is honored at the next safe point.

![Run status and worker loop](docs/images/tabular-hub-3-run-status-and-worker-loop.svg)

### Collaboration

Presence and edit locks live in Redis and are fanned out over a pub/sub channel per workspace, so API replicas stay stateless.

![Collaboration](docs/images/tabular-hub-4-collaboration.svg)

## Deployment

The hosted service runs on a single VPS with Docker Compose. Pushing to GitHub starts a pipeline that checks the code, builds the images and deploys them.

![Deployment](docs/images/tabular-hub-6-deployment.svg)

1. **Check.** GitHub Actions runs client, server, lint, secret-scan and SonarQube checks in parallel.
2. **Build.** When all checks pass on `main`, the server and client images are pushed to Docker Hub.
3. **Deploy.** The pipeline connects to the VPS over SSH, pulls the new images and restarts the stack with `deploy.sh`.

Secrets and settings live in the GitHub `production` environment, not in the repository. On the VPS, Caddy serves the app, and data is kept in Docker volumes so it survives redeploys.

## Repository layout

```
client/    React app (editor, runs, resources, billing, collaboration)
server/    FastAPI app, worker, Alembic migrations
deploy/    Caddyfile and VPS scripts
docs/      Architecture and deployment diagrams, self-hosting guide
tests/     Whitebox and blackbox tests, e2e (Playwright), load (k6)
```

## Support

Questions, bugs and feature requests go through [GitHub Issues](https://github.com/Minh1billion/tabular-hub/issues). Issues are public, so never include secrets, tokens or payment details.

## License

MIT. Tabular Hub and [Tabular Manner](https://github.com/Minh1billion/tabular-manner) are both open source.