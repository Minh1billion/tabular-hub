import uuid
from datetime import datetime, timedelta, timezone

import fakeredis
from fakeredis import aioredis as fakeaioredis
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.core.queue as queue_module
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.engine import engine_lifecycle
from app.core.security import create_access_token
from app.main import app
from app.modules.auth.models import User
from app.modules.resources.models import ResourceUsage
from app.modules.run.models import Run, RunEvent
from app.modules.workspace.models import WorkspaceMember

MB = 1024 * 1024


class Step:
    def __init__(self, details, expected, actual, ok, executed=True):
        self.details, self.expected, self.actual, self.ok, self.executed = details, expected, actual, ok, executed

    @property
    def status(self):
        if not self.executed:
            return "Not executed"
        return "Pass" if self.ok else "Fail"


class Case:
    def __init__(self, cid, desc, technique, prereqs, data):
        self.id, self.desc, self.technique, self.prereqs, self.data = cid, desc, technique, prereqs, data
        self.steps: list[Step] = []

    def step(self, details, expected, actual, ok, executed=True):
        self.steps.append(Step(details, expected, actual, ok, executed))

    @property
    def result(self):
        if not all(s.executed for s in self.steps):
            return "Not Executed"
        return "Pass" if all(s.ok for s in self.steps) else "Fail"


def show(r):
    try:
        body = r.json()
    except Exception:
        return f"HTTP {r.status_code}"
    if isinstance(body, dict) and "detail" in body:
        d = body["detail"]
        if isinstance(d, list):
            d = "validation error: " + "; ".join(f"{'.'.join(map(str, e.get('loc', [])[1:]))} - {e.get('type')}" for e in d)
        return f"HTTP {r.status_code}, detail = {d!r}"
    return f"HTTP {r.status_code}"


def detail_of(r):
    try:
        d = r.json().get("detail")
    except Exception:
        return ""
    return d if isinstance(d, str) else str(d)


class Harness:
    def __init__(self):
        self.db_engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        self.Session = sessionmaker(bind=self.db_engine, autocommit=False, autoflush=False)
        Base.metadata.create_all(self.db_engine)

        def _get_db():
            s = self.Session()
            try:
                yield s
            finally:
                s.close()

        app.dependency_overrides[get_db] = _get_db
        server = fakeredis.FakeServer()
        queue_module._client = fakeredis.FakeRedis(server=server, decode_responses=True)
        queue_module._async_client = fakeaioredis.FakeRedis(server=server, decode_responses=True)
        engine_lifecycle.start()

    def close(self):
        engine_lifecycle.stop()
        app.dependency_overrides.clear()

    def reset(self):
        with self.Session() as s:
            for t in reversed(Base.metadata.sorted_tables):
                s.execute(t.delete())
            s.commit()
        queue_module._client.flushall()

    def user(self, email="a@example.com"):
        with self.Session() as s:
            u = User(email=email, display_name=email.split("@")[0])
            s.add(u)
            s.commit()
            s.refresh(u)
            return u

    def client(self, user=None, bearer=False):
        c = TestClient(app)
        if user is not None:
            token = create_access_token(str(user.id))
            if bearer:
                c.headers["Authorization"] = f"Bearer {token}"
            else:
                c.cookies.set("access_token", token)
        return c

    def workspace(self, client, name="WS"):
        r = client.post("/workspaces", json={"name": name})
        assert r.status_code == 201, r.text
        return r.json()

    def add_member(self, workspace_id, user, role):
        with self.Session() as s:
            s.add(WorkspaceMember(workspace_id=uuid.UUID(workspace_id), user_id=user.id, role=role))
            s.commit()

    def add_event(self, run_id, attempt, seq, event):
        with self.Session() as s:
            s.add(RunEvent(run_id=uuid.UUID(run_id), attempt=attempt, seq=seq, event=event, data={},
                           ts=datetime.now(timezone.utc)))
            s.commit()

    def add_usage(self, workspace_id, size, key="old.csv"):
        with self.Session() as s:
            s.add(ResourceUsage(workspace_id=uuid.UUID(workspace_id), key=key, size_bytes=size))
            s.commit()

    def make_run(self, workspace_id, status, kind="pipeline"):
        with self.Session() as s:
            run = Run(workspace_id=uuid.UUID(workspace_id), kind=kind, spec={}, status=status,
                      idempotency_key=str(uuid.uuid4()))
            s.add(run)
            s.commit()
            return str(run.id)

    def presign(self, client, ws_id, size, key=None, idem=None, filename="data.csv"):
        return client.post(f"/workspaces/{ws_id}/resources/presign-upload", json={
            "filename": filename, "key": key or f"k{uuid.uuid4().hex[:6]}", "format": "csv", "overwrite": False,
            "idempotency_key": idem or str(uuid.uuid4()), "content_length": size})


def check(c, h_details, expected, r, code, contains=None, also=True, note=""):
    ok = r.status_code == code and (contains is None or contains in detail_of(r)) and also
    c.step(h_details, expected, show(r) + note, ok)


def tc_01(h):
    c = Case("TC_01", "Verify the API rejects a request without an authentication token",
             "Decision table (R1)",
             ["The system is running; GET /workspaces requires authentication",
              "The request has no access_token cookie, Authorization header or token query parameter"],
             ['endpoint = "GET /workspaces"', "token = (none)"])
    r = h.client().get("/workspaces")
    check(c, "Send GET /workspaces without a token.",
          'The API returns HTTP 401 with detail = "Not authenticated".', r, 401, "Not authenticated")
    return c


def tc_02(h):
    c = Case("TC_02", "Verify the API rejects a token with a bad signature or malformed format",
             "Decision table (R2)",
             ["The system is running", "The request carries an access_token cookie that is not a valid JWT"],
             ['access_token = "garbage"', 'endpoint = "GET /workspaces"'])
    cl = h.client()
    cl.cookies.set("access_token", "garbage")
    r = cl.get("/workspaces")
    check(c, "Send GET /workspaces with the cookie access_token = \"garbage\".",
          'The API returns HTTP 401 with detail = "Invalid or expired token".', r, 401, "Invalid or expired token")
    bad = jwt.encode({"sub": str(uuid.uuid4()), "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                     "another-secret", algorithm=settings.JWT_ALGORITHM)
    cl2 = h.client()
    cl2.cookies.set("access_token", bad)
    r = cl2.get("/workspaces")
    check(c, "Send GET /workspaces with an unexpired JWT signed with a different secret.",
          'The API returns HTTP 401 with detail = "Invalid or expired token".', r, 401, "Invalid or expired token")
    return c


def tc_03(h):
    c = Case("TC_03", "Verify the API rejects an expired token",
             "Decision table (R3) / Time boundary value",
             ["The system is running", "A JWT signed with the correct secret whose expiry (exp) has passed"],
             ["exp = now - 1 hour", 'endpoint = "GET /workspaces"'])
    expired = jwt.encode({"sub": str(uuid.uuid4()), "exp": datetime.now(timezone.utc) - timedelta(hours=1)},
                         settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)
    cl = h.client()
    cl.cookies.set("access_token", expired)
    r = cl.get("/workspaces")
    check(c, "Send GET /workspaces with an expired JWT.",
          'The API returns HTTP 401 with detail = "Invalid or expired token".', r, 401, "Invalid or expired token")
    return c


def tc_04(h):
    c = Case("TC_04", "Verify the API rejects a valid token whose user no longer exists",
             "Decision table (R4)",
             ["The system is running", "A valid, unexpired JWT whose sub matches no user in the database"],
             ["sub = random UUID", 'endpoint = "GET /workspaces"'])
    cl = h.client()
    cl.cookies.set("access_token", create_access_token(str(uuid.uuid4())))
    r = cl.get("/workspaces")
    check(c, "Send GET /workspaces with a valid JWT of a nonexistent user.",
          'The API returns HTTP 401 with detail = "User not found".', r, 401, "User not found")
    return c


def tc_05(h):
    c = Case("TC_05", "Verify a valid login works through both the cookie and the Bearer header",
             "Equivalence partitioning (token source)",
             ["A user exists in the system", "A valid JWT for that user"],
             ['email = "a@example.com"', "token = JWT issued by the system"])
    u = h.user()
    r = h.client(u).get("/workspaces")
    check(c, "Send GET /workspaces with the token in the access_token cookie.",
          "The API returns HTTP 200 and an empty list [].", r, 200, also=r.json() == [])
    r = h.client(u, bearer=True).get("/workspaces")
    check(c, "Send GET /workspaces with the token in the Authorization: Bearer <token> header.",
          "The API returns HTTP 200 and an empty list [].", r, 200, also=r.json() == [])
    return c


def tc_06(h):
    c = Case("TC_06", "Verify OAuth login with an unsupported provider is rejected",
             "Equivalence partitioning (provider)",
             ["The system is running", "Only the google and github providers are supported"],
             ['provider = "facebook"', 'endpoint = "GET /auth/facebook/login"'])
    r = h.client().get("/auth/facebook/login", follow_redirects=False)
    check(c, "Send GET /auth/facebook/login.",
          'The API returns HTTP 400 with detail = "Unsupported provider: facebook".', r, 400, "Unsupported provider: facebook")
    return c


def tc_07(h):
    c = Case("TC_07", "Verify a workspace is created successfully with a valid name",
             "Equivalence partitioning (valid class)",
             ["The user is logged in (Free plan)", "The user has no workspace yet"],
             ['name = "Revenue report"'])
    u = h.user()
    cl = h.client(u)
    r = cl.post("/workspaces", json={"name": "Revenue report"})
    b = r.json() if r.status_code == 201 else {}
    c.step("Send POST /workspaces with name = \"Revenue report\".",
           "The API returns HTTP 201; the body has id, name = \"Revenue report\", role = \"owner\" and owner_id equal to the user's id.",
           show(r) + (f"; name = {b.get('name')!r}, role = {b.get('role')!r}" if b else ""),
           r.status_code == 201 and b.get("name") == "Revenue report" and b.get("role") == "owner"
           and b.get("owner_id") == str(u.id))
    r2 = cl.get("/workspaces")
    names = [w["name"] for w in r2.json()] if r2.status_code == 200 else []
    c.step("Send GET /workspaces to check the workspace list.",
           "The list contains exactly one workspace, \"Revenue report\".", show(r2) + f"; names = {names}",
           r2.status_code == 200 and names == ["Revenue report"])
    return c


def tc_08(h):
    c = Case("TC_08", "Verify workspace creation is rejected when the name is empty",
             "Boundary value (name length = 0)",
             ["The user is logged in", "Constraint: name length is between 1 and 200 characters"],
             ['name = ""'])
    cl = h.client(h.user())
    r = cl.post("/workspaces", json={"name": ""})
    check(c, "Send POST /workspaces with name = \"\".", "The API returns HTTP 422 (validation error).", r, 422)
    r = cl.post("/workspaces", json={})
    check(c, "Send POST /workspaces without a name field.", "The API returns HTTP 422 (missing required field).", r, 422)
    return c


def tc_09(h):
    c = Case("TC_09", "Verify the valid boundaries of the workspace name length (1 and 200 characters)",
             "Boundary value analysis",
             ["The user is logged in (Free plan)", "Constraint: name length is between 1 and 200 characters"],
             ['name 1 = "A" (1 character)', 'name 2 = "B" x 200 (200 characters)'])
    cl = h.client(h.user())
    r = cl.post("/workspaces", json={"name": "A"})
    check(c, "Send POST /workspaces with a name of exactly 1 character.", "The API returns HTTP 201 (valid lower bound).", r, 201)
    r = cl.post("/workspaces", json={"name": "B" * 200})
    check(c, "Send POST /workspaces with a name of exactly 200 characters.", "The API returns HTTP 201 (valid upper bound).", r, 201)
    return c


def tc_10(h):
    c = Case("TC_10", "Verify workspace creation is rejected when the name exceeds 200 characters",
             "Boundary value analysis (upper bound + 1)",
             ["The user is logged in", "Constraint: name length is at most 200 characters"],
             ['name = "C" x 201 (201 characters)'])
    r = h.client(h.user()).post("/workspaces", json={"name": "C" * 201})
    check(c, "Send POST /workspaces with a 201-character name.", "The API returns HTTP 422 (length limit exceeded).", r, 422)
    return c


def tc_11(h):
    c = Case("TC_11", "Verify workspace creation is rejected when the name is only whitespace",
             "Error guessing",
             ["The user is logged in", "Business rule: a workspace name must have meaningful content"],
             ['name = "   " (3 spaces)'])
    r = h.client(h.user()).post("/workspaces", json={"name": "   "})
    check(c, "Send POST /workspaces with a name made only of spaces.",
          "The API rejects it with HTTP 422 because the name has no content.", r, 422)
    return c


def tc_12(h):
    c = Case("TC_12", "Verify the Free plan workspace limit (at most 5)",
             "Boundary value analysis (count)",
             ["The user is logged in on the Free plan", "The user has no workspace yet",
              "Free plan limit: max_workspaces = 5"],
             ['name = "WS1", "WS2", "WS3", "WS4", "WS5", "WS6"'])
    cl = h.client(h.user())
    for i in (1, 2, 3, 4, 5):
        r = cl.post("/workspaces", json={"name": f"WS{i}"})
        check(c, f"Create workspace number {i} (currently {i - 1}).", "The API returns HTTP 201.", r, 201)
    r = cl.post("/workspaces", json={"name": "WS6"})
    check(c, "Create workspace number 6 (the limit of 5 is reached).",
          'The API returns HTTP 402 with detail = "Workspace limit reached (5)".', r, 402, "Workspace limit reached (5)")
    return c


def tc_13(h):
    c = Case("TC_13", "Verify access to a nonexistent workspace or a malformed id",
             "Equivalence partitioning (invalid id)",
             ["The user is logged in"],
             ['workspace_id 1 = random UUID', 'workspace_id 2 = "abc"'])
    cl = h.client(h.user())
    r = cl.get(f"/workspaces/{uuid.uuid4()}")
    check(c, "Send GET /workspaces/{id} with a UUID that does not exist.",
          'The API returns HTTP 404 with detail = "Workspace not found".', r, 404, "Workspace not found")
    r = cl.get("/workspaces/abc")
    check(c, "Send GET /workspaces/abc (not a UUID).", "The API returns HTTP 422.", r, 422)
    return c


def tc_14(h):
    c = Case("TC_14", "Verify a deleted workspace is no longer accessible",
             "State transition (active -> deleted)",
             ["The user is logged in and owns an empty workspace"],
             ['name = "Temp"'])
    cl = h.client(h.user())
    ws = h.workspace(cl, "Temp")
    r = cl.delete(f"/workspaces/{ws['id']}")
    check(c, "Send DELETE /workspaces/{id} as the workspace owner.", "The API returns HTTP 204.", r, 204)
    r = cl.get(f"/workspaces/{ws['id']}")
    check(c, "Send GET /workspaces/{id} after deletion.",
          'The API returns HTTP 404 with detail = "Workspace not found".', r, 404, "Workspace not found")
    r = cl.get("/workspaces")
    check(c, "Send GET /workspaces.", "The list no longer contains the deleted workspace.", r, 200, also=r.json() == [])
    return c


def _two_users(h):
    a, b = h.user("a@example.com"), h.user("b@example.com")
    ca, cb = h.client(a), h.client(b)
    return ca, cb, h.workspace(ca, "A's workspace")


IDOR_PRE = ["Users A and B both exist and are logged in", "A owns a workspace; B is not a member"]


def tc_15(h):
    c = Case("TC_15", "Verify user B cannot view user A's workspace",
             "Error guessing - IDOR", IDOR_PRE, ["workspace_id = id of A's workspace"])
    ca, cb, ws = _two_users(h)
    r = cb.get(f"/workspaces/{ws['id']}")
    check(c, "B sends GET /workspaces/{A's id}.",
          'The API returns HTTP 403 with detail = "Not allowed to access this workspace".', r, 403,
          "Not allowed to access this workspace")
    r = ca.get(f"/workspaces/{ws['id']}")
    check(c, "A sends GET /workspaces/{A's id}.", "The API returns HTTP 200 (the owner can still access it).", r, 200)
    return c


def tc_16(h):
    c = Case("TC_16", "Verify user B cannot rename or delete user A's workspace",
             "Error guessing - IDOR", IDOR_PRE, ['new name = "Hijacked"'])
    ca, cb, ws = _two_users(h)
    r = cb.patch(f"/workspaces/{ws['id']}", json={"name": "Hijacked"})
    check(c, "B sends PATCH /workspaces/{A's id} with a new name.", "The API returns HTTP 403.", r, 403)
    r = cb.delete(f"/workspaces/{ws['id']}")
    check(c, "B sends DELETE /workspaces/{A's id}.", "The API returns HTTP 403.", r, 403)
    r = ca.get(f"/workspaces/{ws['id']}")
    check(c, "A sends GET /workspaces/{A's id} to check the data is unchanged.",
          'The API returns HTTP 200 and the name is still "A\'s workspace".', r, 200,
          also=r.json().get("name") == "A's workspace")
    return c


def tc_17(h):
    c = Case("TC_17", "Verify user B's workspace list does not contain user A's workspace",
             "Error guessing - IDOR", IDOR_PRE, ["endpoint = GET /workspaces"])
    ca, cb, ws = _two_users(h)
    r = cb.get("/workspaces")
    check(c, "B sends GET /workspaces.", "The API returns HTTP 200 and an empty list.", r, 200, also=r.json() == [])
    r = ca.get("/workspaces")
    check(c, "A sends GET /workspaces.", "The API returns HTTP 200 with exactly A's one workspace.", r, 200,
          also=[w["id"] for w in r.json()] == [ws["id"]])
    return c


def tc_18(h):
    c = Case("TC_18", "Verify user B cannot read the run history or cancel a run of user A",
             "Error guessing - IDOR", IDOR_PRE + ["A's workspace has one run in the queued status"],
             ["workspace_id and run_id of A"])
    ca, cb, ws = _two_users(h)
    run_id = h.make_run(ws["id"], "queued")
    r = cb.get(f"/workspaces/{ws['id']}/runs")
    check(c, "B sends GET /workspaces/{A's id}/runs.", "The API returns HTTP 403.", r, 403)
    r = cb.get(f"/workspaces/{ws['id']}/runs/{run_id}")
    check(c, "B sends GET /workspaces/{A's id}/runs/{run_id}.", "The API returns HTTP 403.", r, 403)
    r = cb.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    check(c, "B sends POST /workspaces/{A's id}/runs/{run_id}/cancel.", "The API returns HTTP 403.", r, 403)
    r = ca.get(f"/workspaces/{ws['id']}/runs/{run_id}")
    check(c, "A checks that the run is still queued.", 'The API returns HTTP 200, status = "queued".', r, 200,
          also=r.json().get("status") == "queued")
    return c


def tc_19(h):
    c = Case("TC_19", "Verify user B cannot upload data to user A's workspace",
             "Error guessing - IDOR", IDOR_PRE, ["content_length = 1024", 'filename = "data.csv"'])
    ca, cb, ws = _two_users(h)
    r = h.presign(cb, ws["id"], 1024)
    check(c, "B sends POST /workspaces/{A's id}/resources/presign-upload.", "The API returns HTTP 403.", r, 403)
    r = cb.get(f"/workspaces/{ws['id']}/resources")
    check(c, "B sends GET /workspaces/{A's id}/resources.", "The API returns HTTP 403.", r, 403)
    return c


UP_PRE = ["The user is logged in on the Free plan", "Free plan limits: 100 MB per file, 1 GB total storage"]


def tc_20(h):
    c = Case("TC_20", "Verify the valid boundaries of the upload file size (1 byte and exactly 100 MB)",
             "Boundary value analysis (lower and upper bound)", UP_PRE,
             ["content_length 1 = 1", f"content_length 2 = {100 * MB} (100 MB)"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    for size, label in ((1, "1 byte"), (100 * MB, "exactly 100 MB")):
        r = h.presign(cl, ws["id"], size)
        b = r.json() if r.status_code == 201 else {}
        c.step(f"Send POST presign-upload with content_length = {label}.",
               "The API returns HTTP 201; the body has run_id, upload_url and staging_key.",
               show(r) + (f"; has run_id = {'run_id' in b}, upload_url = {'upload_url' in b}" if b else ""),
               r.status_code == 201 and all(k in b for k in ("run_id", "upload_url", "staging_key")))
    return c


def tc_21(h):
    c = Case("TC_21", "Verify a file above the Free plan 100 MB limit is rejected",
             "Boundary value analysis (upper bound + 1)", UP_PRE, [f"content_length = {100 * MB + 1} (100 MB + 1 byte)"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    r = h.presign(cl, ws["id"], 100 * MB + 1)
    check(c, "Send POST presign-upload with content_length = 100 MB + 1 byte.",
          'The API returns HTTP 413 with a detail starting with "File exceeds plan limit".', r, 413, "File exceeds plan limit")
    return c


def tc_22(h):
    c = Case("TC_22", "Verify invalid file sizes (0, negative) and an empty filename are rejected",
             "Equivalence partitioning (invalid classes)", UP_PRE,
             ["content_length = 0", "content_length = -1", 'filename = ""'])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    r = h.presign(cl, ws["id"], 0)
    check(c, "Send presign-upload with content_length = 0.", "The API returns HTTP 422 (content_length must be > 0).", r, 422)
    r = h.presign(cl, ws["id"], -1)
    check(c, "Send presign-upload with content_length = -1.", "The API returns HTTP 422.", r, 422)
    r = h.presign(cl, ws["id"], 1024, filename="")
    check(c, "Send presign-upload with an empty filename.", "The API returns HTTP 422.", r, 422)
    return c


def tc_23(h):
    c = Case("TC_23", "Verify the Free plan 1 GB total storage limit (exactly at the limit and 1 byte over)",
             "Boundary value analysis (total storage)", UP_PRE + ["The workspace already holds 1004 MB of data"],
             ["used storage = 1004 MB", f"content_length 1 = {20 * MB} (20 MB)", f"content_length 2 = {20 * MB + 1}"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    h.add_usage(ws["id"], 1004 * MB)
    r = h.presign(cl, ws["id"], 20 * MB)
    check(c, "Send presign-upload with a 20 MB file (total = 1024 MB, exactly the limit).",
          "The API returns HTTP 201 (exactly at the limit is still accepted).", r, 201)
    r = h.presign(cl, ws["id"], 20 * MB + 1)
    check(c, "Send presign-upload with a 20 MB + 1 byte file (total exceeds 1 GB by 1 byte).",
          'The API returns HTTP 413 with a detail starting with "Workspace storage limit".', r, 413, "Workspace storage limit")
    return c


def tc_24(h):
    c = Case("TC_24", "Verify idempotency: resending the same idempotency_key does not create another import run",
             "Error guessing (duplicate request)", UP_PRE, ['idempotency_key = "same-key-1"', "content_length = 1024"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    r1 = h.presign(cl, ws["id"], 1024, idem="same-key-1", key="a")
    r2 = h.presign(cl, ws["id"], 1024, idem="same-key-1", key="a")
    check(c, "Send presign-upload the first time with idempotency_key = \"same-key-1\".", "The API returns HTTP 201 with a run_id.", r1, 201)
    same = r1.status_code == 201 and r2.status_code == 201 and r1.json()["run_id"] == r2.json()["run_id"]
    c.step("Send presign-upload a second time with the same idempotency_key.", "The API returns HTTP 201 and the same run_id as the first call.",
           show(r2) + f"; run_id equals the first call = {same}", same)
    runs = cl.get(f"/workspaces/{ws['id']}/runs?kind=import")
    c.step("Send GET /runs?kind=import to count the runs.", "There is exactly one import run.",
           show(runs) + f"; run count = {len(runs.json()) if runs.status_code == 200 else '?'}",
           runs.status_code == 200 and len(runs.json()) == 1)
    return c


def tc_25(h):
    c = Case("TC_25", "Verify upload confirmation when the file is not in staging or the run does not exist",
             "State transition (invalid pending_upload -> queued)", UP_PRE + ["An import run was created in the pending_upload status"],
             ["valid run_id (file not uploaded)", "random run_id"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    run_id = h.presign(cl, ws["id"], 1024).json()["run_id"]
    r = cl.post(f"/workspaces/{ws['id']}/resources/{run_id}/confirm-upload")
    check(c, "Send confirm-upload before the file is uploaded.",
          'The API returns HTTP 400 with detail = "Upload not found in staging".', r, 400, "Upload not found in staging")
    r = cl.post(f"/workspaces/{ws['id']}/resources/{uuid.uuid4()}/confirm-upload")
    check(c, "Send confirm-upload with a run_id that does not exist.",
          'The API returns HTTP 404 with detail = "Import run not found".', r, 404, "Import run not found")
    r = cl.get(f"/workspaces/{ws['id']}/runs/{run_id}")
    check(c, "Check that the run is still pending_upload.", 'The API returns HTTP 200, status = "pending_upload".', r, 200,
          also=r.json().get("status") == "pending_upload")
    return c


RUN_PRE = ["The user is logged in and owns the workspace"]


def _run_case(h, status):
    cl = h.client(h.user())
    ws = h.workspace(cl)
    return cl, ws, h.make_run(ws["id"], status)


def tc_26(h):
    c = Case("TC_26", "Verify cancelling a run that is in the queue (queued)", "State transition (queued -> cancelled)",
             RUN_PRE + ["The workspace has one run in the queued status"], ['status = "queued"'])
    cl, ws, run_id = _run_case(h, "queued")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    b = r.json() if r.status_code == 200 else {}
    c.step("Send POST /runs/{run_id}/cancel.", 'The API returns HTTP 200; status = "cancelled" and cancelled_at is not null.',
           show(r) + f"; status = {b.get('status')!r}, cancelled_at has a value = {b.get('cancelled_at') is not None}",
           r.status_code == 200 and b.get("status") == "cancelled" and b.get("cancelled_at") is not None)
    return c


def tc_27(h):
    c = Case("TC_27", "Verify cancelling a run that is running", "State transition (running -> cancelling)",
             RUN_PRE + ["The workspace has one run in the running status"], ['status = "running"'])
    cl, ws, run_id = _run_case(h, "running")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    check(c, "Send POST /runs/{run_id}/cancel.", 'The API returns HTTP 200; status = "cancelling".', r, 200,
          also=r.json().get("status") == "cancelling")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    check(c, "Send the cancel request a second time (idempotent).", 'The API returns HTTP 200; status is still "cancelling".', r, 200,
          also=r.json().get("status") == "cancelling")
    return c


def tc_28(h):
    c = Case("TC_28", "Verify a finished run (completed, failed, cancelled) cannot be cancelled",
             "State transition (invalid transitions)", RUN_PRE + ["The workspace has 3 runs: completed, failed, cancelled"],
             ['status = "completed" / "failed" / "cancelled"'])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    for st in ("completed", "failed", "cancelled"):
        rid = h.make_run(ws["id"], st)
        r = cl.post(f"/workspaces/{ws['id']}/runs/{rid}/cancel")
        check(c, f"Send POST /runs/{{run_id}}/cancel for a {st} run.",
              f'The API returns HTTP 409 with detail = "Run already {st}".', r, 409, f"Run already {st}")
    return c


def tc_29(h):
    c = Case("TC_29", "Verify reading and cancelling a nonexistent run", "Equivalence partitioning (nonexistent id)",
             RUN_PRE, ["run_id = random UUID"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    rid = uuid.uuid4()
    r = cl.get(f"/workspaces/{ws['id']}/runs/{rid}")
    check(c, "Send GET /runs/{run_id} for a nonexistent run.", 'The API returns HTTP 404 with detail = "Run not found".', r, 404, "Run not found")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{rid}/cancel")
    check(c, "Send POST /runs/{run_id}/cancel for a nonexistent run.", 'The API returns HTTP 404 with detail = "Run not found".', r, 404,
          "Run not found")
    return c


def tc_30(h):
    c = Case("TC_30", "Verify the boundaries of the limit parameter when listing run history (1..100)",
             "Boundary value analysis", RUN_PRE + ["Rule: limit is between 1 and 100, default 20; offset >= 0"],
             ["limit = 0, 1, 100, 101", "offset = -1"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    base = f"/workspaces/{ws['id']}/runs"
    for q, code, why in (("limit=0", 422, "below the bound"), ("limit=1", 200, "lower bound"), ("limit=100", 200, "upper bound"),
                         ("limit=101", 422, "above the bound"), ("offset=-1", 422, "negative offset")):
        r = cl.get(f"{base}?{q}")
        check(c, f"Send GET /runs?{q} ({why}).", f"The API returns HTTP {code}.", r, code)
    return c


def tc_31(h):
    c = Case("TC_31", "Verify filtering run history by status and kind", "Equivalence partitioning (filters)",
             RUN_PRE + ["The workspace has 3 runs: queued (pipeline), completed (pipeline), completed (import)"],
             ["status = completed", "kind = import"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    h.make_run(ws["id"], "queued")
    h.make_run(ws["id"], "completed")
    h.make_run(ws["id"], "completed", kind="import")
    base = f"/workspaces/{ws['id']}/runs"
    r = cl.get(base)
    check(c, "Send GET /runs (no filter).", "The API returns HTTP 200 with 3 runs.", r, 200, also=len(r.json()) == 3)
    r = cl.get(f"{base}?status=completed")
    check(c, "Send GET /runs?status=completed.", "The API returns HTTP 200 with 2 runs, all completed.", r, 200,
          also=len(r.json()) == 2 and all(x["status"] == "completed" for x in r.json()))
    r = cl.get(f"{base}?status=completed&kind=import")
    check(c, "Send GET /runs?status=completed&kind=import.", "The API returns HTTP 200 with exactly one import run.", r, 200,
          also=len(r.json()) == 1 and r.json()[0]["kind"] == "import")
    return c


def tc_32(h):
    c = Case("TC_32", "Verify the default subscription information of a new user", "Equivalence partitioning (Free plan)",
             ["The user is logged in and has not bought any plan", "The user has 2 workspaces"], ["tier = free"])
    cl = h.client(h.user())
    h.workspace(cl, "A")
    h.workspace(cl, "B")
    r = cl.get("/billing/subscription")
    b = r.json() if r.status_code == 200 else {}
    exp = {"tier": "free", "status": "active", "max_workspaces": 5, "workspace_count": 2,
           "max_resource_size_bytes": 100 * MB, "max_total_storage_bytes": 1024 * MB, "storage_used_bytes": 0}
    c.step("Send GET /billing/subscription.",
           "The API returns HTTP 200: tier = free, status = active, max_workspaces = 5, workspace_count = 2, "
           "file limit 100 MB, total limit 1 GB, 0 bytes used.",
           show(r) + "; " + ", ".join(f"{k} = {b.get(k)}" for k in exp) if b else show(r),
           r.status_code == 200 and all(b.get(k) == v for k, v in exp.items()))
    return c


def tc_33(h):
    c = Case("TC_33", "Verify creating a checkout session with an invalid or priceless plan", "Equivalence partitioning (plan)",
             ["The user is logged in (Free plan)"], ['tier = "abc"', 'tier = "free"'])
    cl = h.client(h.user())
    for tier in ("abc", "free"):
        r = cl.post("/billing/checkout-session", json={"tier": tier})
        check(c, f"Send POST /billing/checkout-session with tier = \"{tier}\".",
              f'The API returns HTTP 400 with detail = "Unknown plan: {tier}".', r, 400, f"Unknown plan: {tier}")
    r = h.client().post("/billing/checkout-session", json={"tier": "pro"})
    check(c, "Send POST /billing/checkout-session while not logged in.", "The API returns HTTP 401.", r, 401)
    return c


def tc_34(h):
    c = Case("TC_34", "Verify opening the billing portal when there is no billing account", "Error guessing",
             ["The user is logged in and has never paid (no stripe_customer_id)"], ["endpoint = POST /billing/portal-session"])
    r = h.client(h.user()).post("/billing/portal-session")
    check(c, "Send POST /billing/portal-session.", 'The API returns HTTP 400 with detail = "No billing account found".', r, 400,
          "No billing account found")
    return c


def tc_35(h):
    c = Case("TC_35", "Verify the Stripe webhook rejects a request with an invalid signature", "Error guessing (security)",
             ["The system is running; the webhook endpoint is public (no login required)"],
             ['body = "{}"', 'header stripe-signature = "bad"'])
    r = h.client().post("/billing/webhook/stripe", content=b"{}", headers={"stripe-signature": "bad"})
    check(c, "Send POST /billing/webhook/stripe with a bad signature.",
          'The API returns HTTP 400 with a detail starting with "Webhook error".', r, 400, "Webhook error")
    r = h.client().post("/billing/webhook/stripe", content=b"{}")
    check(c, "Send POST /billing/webhook/stripe without the stripe-signature header.",
          'The API returns HTTP 400 with a detail starting with "Webhook error".', r, 400, "Webhook error")
    return c


ROLE_PRE = ["Owner A, member M and viewer V exist and are logged in", "M and V were added to A's workspace"]


def _team(h):
    owner, member, viewer = h.user("owner@example.com"), h.user("m@example.com"), h.user("v@example.com")
    co = h.client(owner)
    ws = h.workspace(co, "A's workspace")
    h.add_member(ws["id"], member, "member")
    h.add_member(ws["id"], viewer, "viewer")
    return co, h.client(member), h.client(viewer), member, ws


def tc_36(h):
    c = Case("TC_36", "Verify only the owner can invite, list or remove members and revoke invitations",
             "Equivalence partitioning (role) - negative", ROLE_PRE,
             ['invited email = "x@example.com"', 'role = "member"'])
    co, cm, cv, member, ws = _team(h)
    base = f"/workspaces/{ws['id']}"
    for who, cl in (("Member M", cm), ("Viewer V", cv)):
        r = cl.post(f"{base}/members", json={"email": "x@example.com", "role": "member"})
        check(c, f"{who} sends POST /workspaces/{{id}}/members.",
              'The API returns HTTP 403 with detail = "Only the workspace owner can do this".', r, 403,
              "Only the workspace owner can do this")
        r = cl.get(f"{base}/members")
        check(c, f"{who} sends GET /workspaces/{{id}}/members.", "The API returns HTTP 403.", r, 403)
        r = cl.delete(f"{base}/members/{member.id}")
        check(c, f"{who} sends DELETE /workspaces/{{id}}/members/{{user_id}}.", "The API returns HTTP 403.", r, 403)
        r = cl.delete(f"{base}/invitations/{uuid.uuid4()}")
        check(c, f"{who} sends DELETE /workspaces/{{id}}/invitations/{{id}}.", "The API returns HTTP 403.", r, 403)
    r = co.get(f"{base}/members")
    check(c, "Owner A sends GET /workspaces/{id}/members (control).", "The API returns HTTP 200.", r, 200)
    return c


def tc_37(h):
    c = Case("TC_37", "Verify a shared workspace is listed with the caller's role and a viewer is read-only",
             "Equivalence partitioning (role)", ROLE_PRE, ['new name = "x"', "content_length = 10"])
    co, cm, cv, member, ws = _team(h)
    base = f"/workspaces/{ws['id']}"
    for who, cl, role in (("M", cm, "member"), ("V", cv, "viewer")):
        r = cl.get("/workspaces")
        check(c, f"{who} sends GET /workspaces.", f'The API returns HTTP 200 with the shared workspace and role = "{role}".',
              r, 200, also=[(w["id"], w["role"]) for w in r.json()] == [(ws["id"], role)])
        r = cl.get(base)
        check(c, f"{who} sends GET /workspaces/{{id}}.", f'The API returns HTTP 200 with role = "{role}".', r, 200,
              also=r.json().get("role") == role)
    r = cv.patch(base, json={"name": "x"})
    check(c, "V sends PATCH /workspaces/{id}.", 'The API returns HTTP 403 with detail "view-only".', r, 403, "view-only")
    r = h.presign(cv, ws["id"], 10)
    check(c, "V sends POST /workspaces/{id}/resources/presign-upload.", "The API returns HTTP 403.", r, 403)
    r = cm.patch(base, json={"name": "x"})
    check(c, "M sends PATCH /workspaces/{id} with a new name.",
          'The API returns HTTP 403 with detail "Only the workspace owner can rename this workspace".', r, 403,
          "Only the workspace owner can rename")
    r = h.presign(cm, ws["id"], 10)
    check(c, "M sends POST /workspaces/{id}/resources/presign-upload (control).", "The API returns HTTP 201.", r, 201)
    return c


def tc_38(h):
    c = Case("TC_38", "Verify run events are returned in order and only to people who can access the workspace",
             "Equivalence partitioning (access) and error guessing",
             ["Owner A and viewer V exist; stranger S has no access", "A run exists with events stored out of order"],
             ["events (attempt, seq): (2,1), (1,2), (1,1)"])
    co, cm, cv, member, ws = _team(h)
    run_id = h.make_run(ws["id"], "completed")
    for attempt, seq, event in [(2, 1, "started"), (1, 2, "node_done"), (1, 1, "started")]:
        h.add_event(run_id, attempt, seq, event)
    url = f"/workspaces/{ws['id']}/runs/{run_id}/events/history"
    r = co.get(url)
    check(c, "Owner A sends GET /workspaces/{id}/runs/{run_id}/events/history.",
          "The API returns HTTP 200 with events ordered by attempt then seq: (1,1), (1,2), (2,1).", r, 200,
          also=[(e["attempt"], e["seq"]) for e in r.json()] == [(1, 1), (1, 2), (2, 1)])
    r = cv.get(url)
    check(c, "Viewer V sends the same request.", "The API returns HTTP 200 (read access is enough).", r, 200)
    r = h.client(h.user("s@example.com")).get(url)
    check(c, "Stranger S sends the same request.", "The API returns HTTP 403.", r, 403)
    r = co.get(f"/workspaces/{ws['id']}/runs/{uuid.uuid4()}/events/history")
    check(c, "Owner A requests the history of a nonexistent run.", "The API returns HTTP 404.", r, 404)
    return c


def tc_39(h):
    c = Case("TC_39", "Verify the boundaries of limit and offset when previewing a dataset (limit 1..1000)",
             "Boundary value analysis", ["User A is logged in and owns a workspace"],
             ["limit = 0, 1, 1000, 1001", "offset = -1"])
    co = h.client(h.user())
    ws = h.workspace(co)
    url = f"/workspaces/{ws['id']}/resources/missing"
    for limit in (0, 1001):
        r = co.get(url, params={"limit": limit})
        check(c, f"Send GET {url} with limit = {limit}.", "The API returns HTTP 422 (outside 1..1000).", r, 422)
    for limit in (1, 1000):
        r = co.get(url, params={"limit": limit})
        check(c, f"Send GET {url} with limit = {limit}.",
              "The limit is accepted: the API answers HTTP 404 because the dataset does not exist, not HTTP 422.", r, 404)
    r = co.get(url, params={"offset": -1})
    check(c, f"Send GET {url} with offset = -1.", "The API returns HTTP 422.", r, 422)
    return c


CASES = [globals()[f"tc_{i:02d}"] for i in range(1, 40)]
