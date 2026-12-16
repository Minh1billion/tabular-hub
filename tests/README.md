# Tests

| Folder | What it covers | Needs |
| --- | --- | --- |
| `whitebox/` | Unit tests for server internals: billing and webhooks, runs and the worker (processor, queue, isolation, limits), the collaboration hub, workspace membership and invitations, auth and plan limits | Nothing external |
| `blackbox/` | 35 API test cases driven through FastAPI's `TestClient` | Nothing external (in-memory SQLite and fakeredis) |
| `e2e/` | Playwright browser tests | Running stack and a JWT |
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

1. Start the stack: `docker compose up -d`
2. Create a JWT for an existing user from `server/`: `python -c "from app.core.security import create_access_token; print(create_access_token('<user_id>'))"`
3. Run the tests:

```bash
cd tests/e2e
npm install
npx playwright install chromium
E2E_ACCESS_TOKEN=<jwt> npm test
npm run report
```

Optional variables: `E2E_BASE_URL` (default `http://localhost:5173`) and `E2E_API_URL` (default `http://localhost:8000`).

Local mode specs run only with `E2E_AUTH_DISABLED=1` against a stack started with `AUTH_ENABLED=false`; no token is needed for them.

## Load

```bash
k6 run -e BASE_URL=http://localhost:8000 -e ACCESS_TOKEN=<jwt> -e WORKSPACE_ID=<uuid> tests/load/k6_tabular_hub.js
```

`ACCESS_TOKEN` and `WORKSPACE_ID` are optional. Without them only `/health` is exercised.
