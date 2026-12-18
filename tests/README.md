# Tests

| Folder | What it covers | Needs |
| --- | --- | --- |
| `whitebox/` | Unit tests for server internals: billing and webhooks, runs and the worker (processor, queue, isolation, limits), the collaboration hub, workspace membership and invitations, auth and plan limits | Nothing external |
| `blackbox/` | 39 API test cases driven through FastAPI's `TestClient` | Nothing external (in-memory SQLite and fakeredis) |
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

- Whitebox files are named `test_<area>_<topic>.py` (for example `test_billing_webhook.py`) and each test function describes the behavior it checks (`test_duplicate_event_is_ignored`). Function names carry no numbers; the test ID is a marker (see Test IDs below).
- Blackbox cases are rows in `blackbox/cases.py`; their `TC_NN` IDs belong to that table, not to function names.
- Run one area with `pytest tests/whitebox/test_<area>_*.py` or select by behavior with `pytest -k <words>`.

## Test IDs

Every test has a short, stable ID, so it can be referred to without a path or a long function name. The ID is the same in the code, in the test output and in any document that mentions the test.

| ID | Layer | Where the ID lives |
| --- | --- | --- |
| `WB-nnn` | Whitebox | `@pytest.mark.test_id("WB-022")` above the test function |
| `TC_nn` | Black-box API case | The case id in `blackbox/cases.py` |
| `E2E-nn` | Playwright | Start of the test title: `E2E-08 creates a workspace ...` |
| `PF-nn` | k6 scenario | Scenario list at the top of `load/k6_tabular_hub.js` |
| `UI-nn` | Vitest (client) | Start of the test title: `UI-05 writes simple arithmetic` |
| `UT-nnn`, `IT-nnn` | Unit and integration tests of Tabular Manner | The same marker, in that repository |

One ID belongs to one test function; the cases a parametrized function expands into share it. IDs are never reused or renumbered: a new test takes the next free number of its prefix (find it with `python tests/list_ids.py`), and a deleted test leaves its number unused.

```bash
python tests/list_ids.py          # every ID with its file and test name
python tests/list_ids.py --check  # fails on a duplicate, a malformed ID or a test without one
pytest -m test_id                 # run only tests that carry the marker (all of them)
```

The script also reads Tabular Manner when it sits next to this repository (`../tabular-manner`, or pass `--manner PATH`).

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

[k6](https://k6.io/docs/get-started/installation/) script that drives the API with a mix of traffic. `setup()` creates its own workspace with a dataset and `teardown()` deletes it, so only a token is needed (see E2E for how to create one).

```bash
k6 run -e ACCESS_TOKEN=$E2E_ACCESS_TOKEN tests/load/k6_tabular_hub.js                    # load profile, ~2 min
k6 run -e ACCESS_TOKEN=... -e PROFILE=smoke tests/load/k6_tabular_hub.js                 # ~30 s sanity check
k6 run -e ACCESS_TOKEN=... -e PROFILE=stress -e SCENARIOS=browse,runs tests/load/k6_tabular_hub.js
```

| Scenario | What it does |
| --- | --- |
| `browse` | Ramping virtual users read account, workspace, run history, dataset list and dataset preview pages |
| `runs` | Starts a 6-node pipeline at a steady rate, waits for it to finish, deletes its output. Rejections from plan limits (402/409/429) are counted as `run_rejected`, not as failures |
| `imports` | Uploads a CSV through presign, upload, confirm and waits for the import |
| `crud` | Creates, renames and deletes a workspace |

| Profile | Duration | Purpose |
| --- | --- | --- |
| `smoke` | ~30 s | Check the script and stack work |
| `load` (default) | ~2 min | Typical busy period |
| `stress` | ~5 min | Ramp to 250 browsing users to find the breaking point |
| `soak` | ~30 min | Steady traffic to catch leaks and slow degradation |

Options (all `-e NAME=value`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `BASE_URL` | `http://localhost:8000` | API under test |
| `ACCESS_TOKEN` | unset | Session JWT. Without it only `/health` is called |
| `PROFILE`, `SCENARIOS` | `load`, all | See above. `SCENARIOS` is a comma-separated list |
| `DATA_ROWS`, `IMPORT_ROWS` | `2000`, `500` | Size of the dataset runs read and of the files imports upload |
| `BROWSE_P95_MS`, `BROWSE_P99_MS`, `RUN_P95_MS`, `IMPORT_P95_MS` | `500`, `1500`, `30000`, `20000` | Latency budgets (thresholds) |
| `WORKSPACE_ID`, `DATASET_KEY` | unset | Use an existing workspace and dataset instead of creating one |
| `SUMMARY_FILE` | unset | Also write the full k6 summary as JSON to this path |

Run the load test against a staging stack, not production: it creates workspaces and runs pipelines. On the free plan only 2 runs can be active at once, so a high `runs` rate will show up as `run_rejected`.

