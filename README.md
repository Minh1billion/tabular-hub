![Tabular Hub](logo.svg)

# Tabular Hub

The web app for [Tabular Manner](https://github.com/Minh1billion/tabular-manner).

![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)

Tabular Hub is a web application for building and running data processing workflows over tabular data, without writing code. Users design a workflow visually by connecting processing steps on a canvas, then run it to turn raw input data into the output they need - and can revisit every run afterward to see exactly what happened.

## Table of contents

- [Why Tabular Hub](#why-tabular-hub)
- [Core concepts](#core-concepts)
- [End-to-end journey](#end-to-end-journey)
- [Signing in](#signing-in)
- [Workspaces](#workspaces)
- [Sharing and collaboration](#sharing-and-collaboration)
- [Bringing in data](#bringing-in-data)
- [Designing a workflow](#designing-a-workflow)
- [Validating and running a workflow](#validating-and-running-a-workflow)
- [Following and controlling a run](#following-and-controlling-a-run)
- [Getting results out](#getting-results-out)
- [How background work is handled](#how-background-work-is-handled)
- [Plans and usage limits](#plans-and-usage-limits)
- [Architecture](#architecture)

## Why Tabular Hub

Filtering, cleaning, joining, and reshaping tabular data are things almost every project needs, but they are usually solved with one-off scripts that get rewritten each time. Tabular Hub turns this kind of work into a visual, reusable workflow: build it once, save it, run it again whenever the input changes, and always know what happened in every past run.

It is aimed at anyone who needs to process tabular data - CSVs, exports, reports - without setting up a coding environment, as well as at technical users who want a shareable, auditable way to describe repeatable data pipelines.

## Core concepts

Tabular Hub is organized around a few simple ideas:

- **Workspace** - a personal project area. Everything below belongs to a workspace: its data, its workflow, and its history of runs. A user can have several workspaces, one for each project.
- **Resource** - a dataset that has been brought into a workspace. Each resource has a name and can be previewed and inspected independently of the workflow.
- **Workflow** - a set of processing steps ("nodes") arranged on a canvas and connected in the order data should flow through them. A workflow can be saved, reopened, and edited at any time.
- **Node** - a single processing step in a workflow, such as reading a dataset, filtering rows, joining two sources, or writing a result. Some nodes are built in; users can also define their own custom steps to reuse across workflows.
- **Run** - one execution of a workflow (or of an import/export operation) against real data. Every run is recorded with its status and a timeline of what happened, so it can be reviewed or compared later.

## End-to-end journey

```mermaid
flowchart TD
    A[Sign in with Google or GitHub] --> B[Create or open a Workspace]
    B --> C[Bring in a dataset]
    C --> D[Design a workflow on the canvas]
    D --> E[Validate the workflow]
    E -->|Issues found| D
    E -->|Looks good| F[Run the workflow]
    F --> G[Watch progress in real time]
    G --> H[Review the result]
    H --> I[Export or download the output]
    H --> J[Look back at run history anytime]
    J --> D
```

## Signing in

There is no separate account or password to create for Tabular Hub. Users sign in with an existing Google or GitHub account, and the app uses that identity going forward.

## Workspaces

After signing in, a user creates a Workspace for each project they want to keep separate. Inside the workspace list, a user can:

- create a new Workspace,
- browse existing ones,
- open a Workspace to work inside it,
- or remove a Workspace that is no longer needed.

Everything a user does afterward - bringing in data, building a workflow, running it - happens inside a chosen Workspace, and stays scoped to it.

## Sharing and collaboration

A workspace does not have to be a solo project. Its owner can invite other people by email. An invitation stays pending until the invited person signs in, and it expires after a configurable number of days if it is never accepted. Members can be removed and pending invitations revoked at any time.

There are two roles:

| Action | Owner | Member |
| --- | --- | --- |
| Open the workspace, edit the workflow, manage datasets and custom steps | Yes | Yes |
| Validate, run and cancel workflows; view run history | Yes | Yes |
| Invite or remove members, revoke invitations, delete the workspace | Yes | - |

When several people have the same workspace open, everyone sees who else is present. While someone is editing a step or a connection, it is locked for the others, and saving a workflow that is older than the latest saved version is rejected so nobody silently overwrites someone else's work - the user is asked to reload instead.

## Bringing in data

Inside a Workspace, users bring in tabular data from their own device to use as input for a workflow. Once added, a dataset:

- is given its own name inside the workspace, so it can be referred to by that name from the workflow,
- can be previewed and inspected - browsing rows and columns - before it's used anywhere,
- can be replaced or removed later,
- is handled the same way regardless of how large or small the file is, since bringing in a large file happens in the background rather than blocking the user (see [How background work is handled](#how-background-work-is-handled)).

## Designing a workflow

A workflow is built by picking processing steps from a library - either built-in steps or ones a user has defined themselves - and placing them on a canvas. Steps are then connected in sequence to describe how data should move and transform from input to output.

```mermaid
flowchart LR
    R[Read dataset] --> F[Filter]
    F --> J[Join with second source]
    J --> AGG[Aggregate]
    AGG --> W[Write result]
```

A workflow can be saved at any point and reopened later for further edits - it doesn't need to be finished or runnable to be saved. Users who need a transformation that isn't covered by a built-in step can define their own reusable step and use it in any workflow, the same way as a built-in one.

## Validating and running a workflow

Before committing to a real run, a user can validate a workflow. Validation checks that the steps are connected correctly and configured with everything they need, without touching any actual data or producing any output. If something is missing or misconfigured, validation reports what and where, so it can be fixed before running for real.

Once a workflow is ready, running it processes the data step by step, in the order laid out on the canvas, and produces the configured output.

## Following and controlling a run

While a run is in progress, its progress can be followed in real time - a user can see which step is currently being worked on and what has completed so far. If a run is no longer needed, it can be stopped partway through; the system honors the request at the next safe point rather than in the middle of a step.

```mermaid
stateDiagram-v2
    [*] --> PendingUpload: import started
    [*] --> Queued: workflow run or export
    PendingUpload --> Queued: upload confirmed
    PendingUpload --> Failed: upload never confirmed
    Queued --> Running: worker picks it up
    Queued --> Cancelled: cancelled before it started
    Running --> Completed: finishes successfully
    Running --> Failed: an error occurs
    Running --> Cancelling: cancellation requested
    Cancelling --> Cancelled: stops at next safe point
    Completed --> [*]
    Failed --> [*]
    Cancelled --> [*]
```

Importing a dataset starts in a "pending upload" state, because the run only begins once the file has actually arrived; an upload that is never confirmed is marked as failed. A run that exceeds its time limit, or is abandoned after too many attempts, is also marked as failed.

Every run - whether it finishes, fails, or is cancelled - is kept in the workspace's run history along with a timeline of what happened during it. This makes it possible to look back at any past run, see exactly what it did, and compare it with others.

## Getting results out

The output of a run stays available as a resource inside the workspace, where it can be previewed the same way as any other dataset. When a user is ready to take a result outside the app, they can export it, and once the export finishes, download it to their own device.

## How background work is handled

Some actions - bringing in a large dataset, or running a workflow - can take a while to finish. Rather than making the user wait for these to complete before responding, Tabular Hub accepts the request immediately, hands the actual work off to be carried out separately, and lets the user follow its progress from there.

The general pattern:

1. A user submits a request - bringing in a dataset, or running a workflow.
2. The app accepts the request, places it in a queue of pending work, and immediately confirms it was received, with a "pending" status.
3. A worker, running independently, picks up the next item from the queue when it's free.
4. The worker carries out the work step by step - for example, reading a dataset, or running a workflow through each of its steps in order.
5. As it makes progress, the worker keeps the status updated, so the user can follow along without needing to wait.
6. When it's done, the worker records the final outcome - completed or failed - along with the result or the reason for failure.
7. At any point, the user can check on the status of the work, and can also ask for it to be stopped, which the worker honors at its next safe point.

```mermaid
sequenceDiagram
    participant User
    participant App
    participant Queue
    participant Worker

    User->>App: Submit request (bring in data / run workflow)
    App->>Queue: Add to queue
    App-->>User: Confirm receipt, status: pending

    Worker->>Queue: Pick up next item
    Worker->>Worker: Work through it step by step
    Worker-->>App: Update progress

    User->>App: Check status at any time
    App-->>User: Current progress

    alt Finishes successfully
        Worker-->>App: Mark completed, store result
        App-->>User: Deliver result
    else Fails
        Worker-->>App: Mark failed, store reason
        App-->>User: Report failure reason
    else User cancels
        User->>App: Request cancellation
        App-->>Worker: Flag for cancellation
        Worker-->>App: Stop at next safe point, mark cancelled
        App-->>User: Confirm cancelled
    end
```

This separation keeps the app responsive to new requests at all times, while the actual processing happens independently, one piece of work at a time.

## Plans and usage limits

Tabular Hub offers a free tier as well as paid plans for people who need more room to work with. Plans differ in how many Workspaces a user can keep at once, how large a single dataset can be, how much data can be stored across all workspaces, how many runs can be active at once, how much memory a single run may use, and how large a dataset can be exported.

| Plan | Workspaces | Max size per dataset | Total storage (all your workspaces) | Concurrent runs | Memory per run | Max export size |
| --- | --- | --- | --- | --- | --- | --- |
| **Free** | 5 | 100 MB | 1 GB | 2 | 1 GB | 200 MB |
| **Pro** | 20 | 1 GB | 50 GB | 4 | 2 GB | 2 GB |
| **Team** | 100 | 2 GB | 500 GB | 8 | 3 GB | 5 GB |

The memory per run is further capped by the worker's `RUN_MEMORY_CEILING_MB` when it is set, and the app shows the effective value.

Limits follow the plan of the workspace owner, and a subscription that is no longer active falls back to the Free limits. A payment that fails (`past_due`) keeps the plan's limits for a grace period (`PAST_DUE_GRACE_DAYS`, 7 days by default), during which the billing page shows when it ends; after that the Free limits apply until the payment succeeds.

Existing data is never deleted automatically. When a plan drops (a downgrade, a cancellation or an expired grace period) and the owner's workspaces or stored data exceed the new limits, the owner gets `OVER_QUOTA_CLEANUP_DAYS` (30 by default) to get back under them. The billing page shows the deadline. Until then everything keeps working apart from the usual limit checks on new workspaces and uploads. After it, the owner's workspaces become read-only: uploading, running workflows, editing a workflow, renaming a workspace and registering custom steps are refused, while viewing, exporting, cancelling runs and deleting data or workspaces stay available so the limits can be met. A user's current usage against their plan's limits is visible from within the app, and upgrading or managing a subscription can be done at any time from the billing section. When creating a workspace or uploading a dataset would go past a limit, the app says so before the request is sent and, where a higher plan exists, names the next plan and what it offers. Members of a shared workspace are pointed to the workspace owner instead, because the owner's plan applies.

## Architecture

Tabular Hub is made of a React/TypeScript client, a FastAPI server and a separate worker process that shares the server's code base (`python -m app.worker.main`). They rely on PostgreSQL for application data, Redis for the run queue (Redis Streams), cancellation flags, live run events, presence and edit locks, an S3-compatible store (MinIO in development) for files in transit, and the [Tabular Manner](https://github.com/Minh1billion/tabular-manner) engine for storing datasets and executing workflows. `docker-compose.yml` starts all of them.

Where each concept from [Core concepts](#core-concepts) actually lives:

| Concept | Stored in |
| --- | --- |
| User, sign-in accounts, subscription | PostgreSQL (`users`, `oauth_accounts`, `subscriptions`) |
| Plan | Static configuration (`PLAN_LIMITS` in `server/app/billing/plans.py`) |
| Workspace, members, invitations | PostgreSQL (`workspaces`, `workspace_members`, `workspace_invitations`) |
| Workflow, nodes, connections | JSON column `workspaces.spec`, versioned by `spec_version` |
| Resource (dataset) | Tabular Manner engine, one bucket per workspace; only its size is kept in `resource_usage` |
| Custom node | Tabular Manner engine node library, per workspace |
| Run, run events | PostgreSQL (`runs`, `run_events`); `runs.kind` is `pipeline`, `import` or `export` |
| Queue, cancel flags, live events | Redis |
| Presence and edit locks | Redis (short-lived keys) |
| Uploads and exports in transit | Staging storage (S3-compatible, or local disk in development) |