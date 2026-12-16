# Tests

| Folder | What it covers | Needs |
| --- | --- | --- |
| `whitebox/` | Unit tests for server internals: billing and webhooks, runs and the worker (processor, queue, isolation, limits), the collaboration hub, workspace membership and invitations, auth and plan limits | Nothing external |
| `blackbox/` | 35 API test cases driven through FastAPI's `TestClient` | Nothing external (in-memory SQLite and fakeredis) |
| `e2e/` | Playwright browser tests: sign-in, workspaces, datasets, pipelines, editor | Running stack and a JWT |
| `load/` | k6 load test (p95 < 500 ms, < 1% failures) | Running stack and `k6` |

## Whitebox and blackbox

```bash
cd server
uv venv
uv pip install -e . pytest fakeredis
source .venv/bin/activate
cd ..
pytest
```

On Windows activate with `.venv\Scripts\activate`. Run from the repository root. Use `pytest tests/whitebox` or `pytest tests/blackbox` for a single suite. Test settings come from `tests/conftest.py`, so no `.env` file is needed.

## Naming

- Whitebox files are named `test_<area>_<topic>.py` (for example `test_billing_webhook.py`) and each test function describes the behavior it checks (`test_duplicate_event_is_ignored`). Numeric IDs are not used in names.
- Blackbox cases are rows in `blackbox/cases.py`; their `TC_NN` IDs belong to that table, not to function names.
- Run one area with `pytest tests/whitebox/test_<area>_*.py` or select by behavior with `pytest -k <words>`.

## E2E

The tests drive a real browser against a running stack and need `AUTH_ENABLED=true`.

1. Start the stack: `docker compose --profile development up -d`
2. Create a test user and a session token. Run it from `server/` with the same environment as the API (inside Docker: `docker compose exec server python /code/../tests/e2e/scripts/e2e_user.py`, or copy the script in):

```bash
cd server
export E2E_ACCESS_TOKEN=$(python ../tests/e2e/scripts/e2e_user.py)
```

3. Run the tests:

```bash
cd tests/e2e
npm install
npx playwright install chromium
npm test
npm run report   # HTML report, written when CI is set
```

Optional variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `E2E_BASE_URL` | `http://localhost:5173` | Where the client runs |
| `E2E_API_URL` | `http://localhost:8000` | Where the API runs |
| `E2E_JWT_SECRET` | unset | The API's `JWT_SECRET`. Enables the logout test, which signs its own disposable session because logging out revokes the token |
| `E2E_CHROMIUM_PATH`, `E2E_CHROMIUM_ARGS` | unset | Use an installed Chromium instead of Playwright's |

How the suite is organised:

- Every test creates its own workspace through the API and deletes it afterwards, so tests are independent and run in parallel (2 workers, which fits the free plan's 5 workspaces and 2 active runs).
- Workspaces named `e2e-*` left behind by an aborted run are removed before the next run.
- The browser starts in English with the product tour dismissed.
- `npm run typecheck` checks the test code.

## Load

```bash
k6 run -e BASE_URL=http://localhost:8000 -e ACCESS_TOKEN=<jwt> -e WORKSPACE_ID=<uuid> tests/load/k6_tabular_hub.js
```

`ACCESS_TOKEN` and `WORKSPACE_ID` are optional. Without them only `/health` is exercised.
