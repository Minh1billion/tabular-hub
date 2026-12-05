"""Kiem thu hop den (black-box) qua API cho Tabular Hub.

Moi ham `tc_xx(h)` thuc thi that cac request qua `TestClient`, so sanh ket qua voi dac ta (Expected Result)
va ghi lai Actual Result. Du lieu nay duoc dung de (1) chay bang pytest, (2) xuat file Excel test case.
"""
import os
import uuid
from datetime import datetime, timedelta, timezone

MB = 1024 * 1024

_ENV = {
    "DATABASE_URL": "sqlite://",
    "JWT_SECRET": "test-jwt-secret",
    "SESSION_SECRET": "test-session-secret",
    "GOOGLE_CLIENT_ID": "x",
    "GOOGLE_CLIENT_SECRET": "x",
    "GITHUB_CLIENT_ID": "x",
    "GITHUB_CLIENT_SECRET": "x",
    "OAUTH_REDIRECT_BASE_URL": "http://testserver",
    "FRONTEND_URL": "http://testserver",
    "ENGINE_BACKEND": "local",
    "ENGINE_STORAGE_ROOT": ".tm_blackbox",
    "STRIPE_SECRET_KEY": "sk_test_x",
    "STRIPE_WEBHOOK_SECRET": "whsec_x",
    "STRIPE_PUBLISHABLE_KEY": "pk_test_x",
    "STRIPE_PRICE_ID_PRO": "price_pro",
    "STRIPE_PRICE_ID_TEAM": "price_team",
}
for _k, _v in _ENV.items():
    os.environ.setdefault(_k, _v)

import fakeredis  # noqa: E402
from fakeredis import aioredis as fakeaioredis  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from jose import jwt  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import app.core.queue as queue_module  # noqa: E402
from app.auth.models import User  # noqa: E402
from app.config import settings  # noqa: E402
from app.core.engine import engine_lifecycle  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.resources.models import ResourceUsage  # noqa: E402
from app.run.models import Run  # noqa: E402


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
        engine_lifecycle.start()  # khoi dong engine cua ung dung (backend local)

    def close(self):
        engine_lifecycle.stop()
        app.dependency_overrides.clear()

    def reset(self):
        with self.Session() as s:
            for t in reversed(Base.metadata.sorted_tables):
                s.execute(t.delete())
            s.commit()
        queue_module._client.flushall()

    # ---- tien ich dung chung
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


# ======================================================================================
# 1. XAC THUC - bang quyet dinh (DT-01)
# ======================================================================================
def tc_01(h):
    c = Case("TC_01", "Kiểm tra API được bảo vệ từ chối request không kèm token xác thực",
             "Bảng quyết định (R1)",
             ["Hệ thống đang chạy; endpoint GET /workspaces yêu cầu đăng nhập",
              "Request không có cookie access_token, header Authorization hay query token"],
             ['endpoint = "GET /workspaces"', "token = (không có)"])
    r = h.client().get("/workspaces")
    check(c, "Gửi GET /workspaces không kèm token.",
          'API trả HTTP 401 với detail = "Not authenticated".', r, 401, "Not authenticated")
    return c


def tc_02(h):
    c = Case("TC_02", "Kiểm tra API từ chối token sai chữ ký hoặc không đúng định dạng",
             "Bảng quyết định (R2)",
             ["Hệ thống đang chạy", "Request mang cookie access_token không phải JWT hợp lệ"],
             ['access_token = "garbage"', 'endpoint = "GET /workspaces"'])
    cl = h.client()
    cl.cookies.set("access_token", "garbage")
    r = cl.get("/workspaces")
    check(c, "Gửi GET /workspaces với cookie access_token = \"garbage\".",
          'API trả HTTP 401 với detail = "Invalid or expired token".', r, 401, "Invalid or expired token")
    bad = jwt.encode({"sub": str(uuid.uuid4()), "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                     "another-secret", algorithm=settings.JWT_ALGORITHM)
    cl2 = h.client()
    cl2.cookies.set("access_token", bad)
    r = cl2.get("/workspaces")
    check(c, "Gửi GET /workspaces với JWT còn hạn nhưng ký bằng secret khác.",
          'API trả HTTP 401 với detail = "Invalid or expired token".', r, 401, "Invalid or expired token")
    return c


def tc_03(h):
    c = Case("TC_03", "Kiểm tra API từ chối token đã hết hạn",
             "Bảng quyết định (R3) / Giá trị biên thời gian",
             ["Hệ thống đang chạy", "Có JWT ký đúng secret nhưng thời điểm hết hạn (exp) đã qua"],
             ["exp = hiện tại - 1 giờ", 'endpoint = "GET /workspaces"'])
    expired = jwt.encode({"sub": str(uuid.uuid4()), "exp": datetime.now(timezone.utc) - timedelta(hours=1)},
                         settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)
    cl = h.client()
    cl.cookies.set("access_token", expired)
    r = cl.get("/workspaces")
    check(c, "Gửi GET /workspaces với JWT đã hết hạn.",
          'API trả HTTP 401 với detail = "Invalid or expired token".', r, 401, "Invalid or expired token")
    return c


def tc_04(h):
    c = Case("TC_04", "Kiểm tra API từ chối token hợp lệ nhưng người dùng không còn tồn tại",
             "Bảng quyết định (R4)",
             ["Hệ thống đang chạy", "JWT hợp lệ, chưa hết hạn, nhưng sub không khớp user nào trong cơ sở dữ liệu"],
             ["sub = UUID ngẫu nhiên", 'endpoint = "GET /workspaces"'])
    cl = h.client()
    cl.cookies.set("access_token", create_access_token(str(uuid.uuid4())))
    r = cl.get("/workspaces")
    check(c, "Gửi GET /workspaces với JWT hợp lệ của user không tồn tại.",
          'API trả HTTP 401 với detail = "User not found".', r, 401, "User not found")
    return c


def tc_05(h):
    c = Case("TC_05", "Kiểm tra đăng nhập hợp lệ bằng cookie và bằng header Bearer đều truy cập được API",
             "Phân hoạch tương đương (nguồn token)",
             ["Đã có user trong hệ thống", "Có JWT hợp lệ của user"],
             ['email = "a@example.com"', "token = JWT do hệ thống cấp"])
    u = h.user()
    r = h.client(u).get("/workspaces")
    check(c, "Gửi GET /workspaces với token trong cookie access_token.",
          "API trả HTTP 200 và danh sách rỗng [].", r, 200, also=r.json() == [])
    r = h.client(u, bearer=True).get("/workspaces")
    check(c, "Gửi GET /workspaces với token trong header Authorization: Bearer <token>.",
          "API trả HTTP 200 và danh sách rỗng [].", r, 200, also=r.json() == [])
    return c


def tc_06(h):
    c = Case("TC_06", "Kiểm tra đăng nhập OAuth với nhà cung cấp không được hỗ trợ",
             "Phân hoạch tương đương (provider)",
             ["Hệ thống đang chạy", "Chỉ hỗ trợ provider google và github"],
             ['provider = "facebook"', 'endpoint = "GET /auth/facebook/login"'])
    r = h.client().get("/auth/facebook/login", follow_redirects=False)
    check(c, "Gửi GET /auth/facebook/login.",
          'API trả HTTP 400 với detail = "Unsupported provider: facebook".', r, 400, "Unsupported provider: facebook")
    return c


# ======================================================================================
# 2. WORKSPACE - gia tri bien, phan hoach tuong duong, doan loi
# ======================================================================================
def tc_07(h):
    c = Case("TC_07", "Kiểm tra tạo workspace mới thành công với tên hợp lệ",
             "Phân hoạch tương đương (lớp hợp lệ)",
             ["Người dùng đã đăng nhập (gói Free)", "Người dùng chưa có workspace nào"],
             ['name = "Báo cáo doanh thu"'])
    u = h.user()
    cl = h.client(u)
    r = cl.post("/workspaces", json={"name": "Báo cáo doanh thu"})
    b = r.json() if r.status_code == 201 else {}
    c.step("Gửi POST /workspaces với name = \"Báo cáo doanh thu\".",
           "API trả HTTP 201; body có id, name = \"Báo cáo doanh thu\", role = \"owner\", owner_id là id của người dùng.",
           show(r) + (f"; name = {b.get('name')!r}, role = {b.get('role')!r}" if b else ""),
           r.status_code == 201 and b.get("name") == "Báo cáo doanh thu" and b.get("role") == "owner"
           and b.get("owner_id") == str(u.id))
    r2 = cl.get("/workspaces")
    names = [w["name"] for w in r2.json()] if r2.status_code == 200 else []
    c.step("Gửi GET /workspaces để kiểm tra danh sách workspace.",
           "Danh sách có đúng 1 workspace \"Báo cáo doanh thu\".", show(r2) + f"; names = {names}",
           r2.status_code == 200 and names == ["Báo cáo doanh thu"])
    return c


def tc_08(h):
    c = Case("TC_08", "Kiểm tra từ chối tạo workspace khi tên rỗng",
             "Giá trị biên (độ dài tên = 0)",
             ["Người dùng đã đăng nhập", "Ràng buộc: độ dài tên từ 1 đến 200 ký tự"],
             ['name = ""'])
    cl = h.client(h.user())
    r = cl.post("/workspaces", json={"name": ""})
    check(c, "Gửi POST /workspaces với name = \"\".", "API trả HTTP 422 (lỗi xác thực dữ liệu).", r, 422)
    r = cl.post("/workspaces", json={})
    check(c, "Gửi POST /workspaces không có trường name.", "API trả HTTP 422 (thiếu trường bắt buộc).", r, 422)
    return c


def tc_09(h):
    c = Case("TC_09", "Kiểm tra giá trị biên hợp lệ của độ dài tên workspace (1 và 200 ký tự)",
             "Phân tích giá trị biên",
             ["Người dùng đã đăng nhập (gói Free)", "Ràng buộc: độ dài tên từ 1 đến 200 ký tự"],
             ['name 1 = "A" (1 ký tự)', 'name 2 = "B" x 200 (200 ký tự)'])
    cl = h.client(h.user())
    r = cl.post("/workspaces", json={"name": "A"})
    check(c, "Gửi POST /workspaces với name có đúng 1 ký tự.", "API trả HTTP 201 (biên dưới hợp lệ).", r, 201)
    r = cl.post("/workspaces", json={"name": "B" * 200})
    check(c, "Gửi POST /workspaces với name có đúng 200 ký tự.", "API trả HTTP 201 (biên trên hợp lệ).", r, 201)
    return c


def tc_10(h):
    c = Case("TC_10", "Kiểm tra từ chối tạo workspace khi tên vượt quá 200 ký tự",
             "Phân tích giá trị biên (biên trên + 1)",
             ["Người dùng đã đăng nhập", "Ràng buộc: độ dài tên tối đa 200 ký tự"],
             ['name = "C" x 201 (201 ký tự)'])
    r = h.client(h.user()).post("/workspaces", json={"name": "C" * 201})
    check(c, "Gửi POST /workspaces với name có 201 ký tự.", "API trả HTTP 422 (vượt giới hạn độ dài).", r, 422)
    return c


def tc_11(h):
    c = Case("TC_11", "Kiểm tra từ chối tạo workspace khi tên chỉ gồm khoảng trắng",
             "Đoán lỗi (Error guessing)",
             ["Người dùng đã đăng nhập", "Yêu cầu nghiệp vụ: tên workspace phải có nội dung có nghĩa"],
             ['name = "   " (3 dấu cách)'])
    r = h.client(h.user()).post("/workspaces", json={"name": "   "})
    check(c, "Gửi POST /workspaces với name gồm toàn dấu cách.",
          "API từ chối với HTTP 422 vì tên không có nội dung.", r, 422)
    return c


def tc_12(h):
    c = Case("TC_12", "Kiểm tra giới hạn số workspace của gói Free (tối đa 3)",
             "Phân tích giá trị biên (số lượng)",
             ["Người dùng đã đăng nhập với gói Free", "Người dùng chưa có workspace nào",
              "Giới hạn gói Free: max_workspaces = 3"],
             ['name = "WS1", "WS2", "WS3", "WS4"'])
    cl = h.client(h.user())
    for i in (1, 2, 3):
        r = cl.post("/workspaces", json={"name": f"WS{i}"})
        check(c, f"Tạo workspace thứ {i} (đang có {i - 1}).", "API trả HTTP 201.", r, 201)
    r = cl.post("/workspaces", json={"name": "WS4"})
    check(c, "Tạo workspace thứ 4 (đã đạt giới hạn 3).",
          'API trả HTTP 402 với detail = "Workspace limit reached (3)".', r, 402, "Workspace limit reached (3)")
    return c


def tc_13(h):
    c = Case("TC_13", "Kiểm tra truy cập workspace không tồn tại hoặc id sai định dạng",
             "Phân hoạch tương đương (id không hợp lệ)",
             ["Người dùng đã đăng nhập"],
             ['workspace_id 1 = UUID ngẫu nhiên', 'workspace_id 2 = "abc"'])
    cl = h.client(h.user())
    r = cl.get(f"/workspaces/{uuid.uuid4()}")
    check(c, "Gửi GET /workspaces/{id} với UUID không tồn tại.",
          'API trả HTTP 404 với detail = "Workspace not found".', r, 404, "Workspace not found")
    r = cl.get("/workspaces/abc")
    check(c, "Gửi GET /workspaces/abc (không phải UUID).", "API trả HTTP 422.", r, 422)
    return c


def tc_14(h):
    c = Case("TC_14", "Kiểm tra workspace đã xóa không còn truy cập được",
             "Chuyển trạng thái (hoạt động → đã xóa)",
             ["Người dùng đã đăng nhập, là chủ của một workspace trống"],
             ['name = "Tạm"'])
    cl = h.client(h.user())
    ws = h.workspace(cl, "Tạm")
    r = cl.delete(f"/workspaces/{ws['id']}")
    check(c, "Gửi DELETE /workspaces/{id} bởi chủ workspace.", "API trả HTTP 204.", r, 204)
    r = cl.get(f"/workspaces/{ws['id']}")
    check(c, "Gửi GET /workspaces/{id} sau khi xóa.",
          'API trả HTTP 404 với detail = "Workspace not found".', r, 404, "Workspace not found")
    r = cl.get("/workspaces")
    check(c, "Gửi GET /workspaces.", "Danh sách không còn workspace đã xóa.", r, 200, also=r.json() == [])
    return c


# ======================================================================================
# 3. PHAN QUYEN (IDOR)
# ======================================================================================
def _two_users(h):
    a, b = h.user("a@example.com"), h.user("b@example.com")
    ca, cb = h.client(a), h.client(b)
    return ca, cb, h.workspace(ca, "WS của A")


IDOR_PRE = ["Có 2 người dùng A và B đều đã đăng nhập", "A là chủ của một workspace; B không phải thành viên"]


def tc_15(h):
    c = Case("TC_15", "Kiểm tra người dùng B không xem được workspace của người dùng A",
             "Đoán lỗi - IDOR", IDOR_PRE, ["workspace_id = id workspace của A"])
    ca, cb, ws = _two_users(h)
    r = cb.get(f"/workspaces/{ws['id']}")
    check(c, "B gửi GET /workspaces/{id của A}.",
          'API trả HTTP 403 với detail = "Not allowed to access this workspace".', r, 403,
          "Not allowed to access this workspace")
    r = ca.get(f"/workspaces/{ws['id']}")
    check(c, "A gửi GET /workspaces/{id của A}.", "API trả HTTP 200 (chủ sở hữu vẫn truy cập được).", r, 200)
    return c


def tc_16(h):
    c = Case("TC_16", "Kiểm tra người dùng B không đổi tên và không xóa được workspace của A",
             "Đoán lỗi - IDOR", IDOR_PRE, ['name mới = "Bị chiếm"'])
    ca, cb, ws = _two_users(h)
    r = cb.patch(f"/workspaces/{ws['id']}", json={"name": "Bị chiếm"})
    check(c, "B gửi PATCH /workspaces/{id của A} với name mới.", "API trả HTTP 403.", r, 403)
    r = cb.delete(f"/workspaces/{ws['id']}")
    check(c, "B gửi DELETE /workspaces/{id của A}.", "API trả HTTP 403.", r, 403)
    r = ca.get(f"/workspaces/{ws['id']}")
    check(c, "A gửi GET /workspaces/{id của A} để kiểm tra dữ liệu không bị thay đổi.",
          'API trả HTTP 200, name vẫn là "WS của A".', r, 200, also=r.json().get("name") == "WS của A")
    return c


def tc_17(h):
    c = Case("TC_17", "Kiểm tra danh sách workspace của B không chứa workspace của A",
             "Đoán lỗi - IDOR", IDOR_PRE, ["endpoint = GET /workspaces"])
    ca, cb, ws = _two_users(h)
    r = cb.get("/workspaces")
    check(c, "B gửi GET /workspaces.", "API trả HTTP 200 và danh sách rỗng.", r, 200, also=r.json() == [])
    r = ca.get("/workspaces")
    check(c, "A gửi GET /workspaces.", "API trả HTTP 200 và có đúng 1 workspace của A.", r, 200,
          also=[w["id"] for w in r.json()] == [ws["id"]])
    return c


def tc_18(h):
    c = Case("TC_18", "Kiểm tra người dùng B không truy cập được lịch sử run và không hủy được run của A",
             "Đoán lỗi - IDOR", IDOR_PRE + ["Workspace của A có 1 run đang ở trạng thái queued"],
             ["workspace_id, run_id của A"])
    ca, cb, ws = _two_users(h)
    run_id = h.make_run(ws["id"], "queued")
    r = cb.get(f"/workspaces/{ws['id']}/runs")
    check(c, "B gửi GET /workspaces/{id của A}/runs.", "API trả HTTP 403.", r, 403)
    r = cb.get(f"/workspaces/{ws['id']}/runs/{run_id}")
    check(c, "B gửi GET /workspaces/{id của A}/runs/{run_id}.", "API trả HTTP 403.", r, 403)
    r = cb.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    check(c, "B gửi POST /workspaces/{id của A}/runs/{run_id}/cancel.", "API trả HTTP 403.", r, 403)
    r = ca.get(f"/workspaces/{ws['id']}/runs/{run_id}")
    check(c, "A kiểm tra run vẫn ở trạng thái queued.", 'API trả HTTP 200, status = "queued".', r, 200,
          also=r.json().get("status") == "queued")
    return c


def tc_19(h):
    c = Case("TC_19", "Kiểm tra người dùng B không tải dữ liệu lên workspace của A",
             "Đoán lỗi - IDOR", IDOR_PRE, ["content_length = 1024", 'filename = "data.csv"'])
    ca, cb, ws = _two_users(h)
    r = h.presign(cb, ws["id"], 1024)
    check(c, "B gửi POST /workspaces/{id của A}/resources/presign-upload.", "API trả HTTP 403.", r, 403)
    r = cb.get(f"/workspaces/{ws['id']}/resources")
    check(c, "B gửi GET /workspaces/{id của A}/resources.", "API trả HTTP 403.", r, 403)
    return c


# ======================================================================================
# 4. IMPORT DU LIEU - gia tri bien dung luong (goi Free: 50 MB / file, 500 MB tong)
# ======================================================================================
UP_PRE = ["Người dùng đã đăng nhập với gói Free", "Giới hạn gói Free: 50 MB mỗi file, 500 MB tổng dung lượng"]


def tc_20(h):
    c = Case("TC_20", "Kiểm tra giá trị biên hợp lệ của kích thước file upload (1 byte và đúng 50 MB)",
             "Phân tích giá trị biên (biên dưới và biên trên)", UP_PRE,
             ["content_length 1 = 1", f"content_length 2 = {50 * MB} (50 MB)"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    for size, label in ((1, "1 byte"), (50 * MB, "đúng 50 MB")):
        r = h.presign(cl, ws["id"], size)
        b = r.json() if r.status_code == 201 else {}
        c.step(f"Gửi POST presign-upload với content_length = {label}.",
               "API trả HTTP 201; body có run_id, upload_url, staging_key.",
               show(r) + (f"; có run_id = {'run_id' in b}, upload_url = {'upload_url' in b}" if b else ""),
               r.status_code == 201 and all(k in b for k in ("run_id", "upload_url", "staging_key")))
    return c


def tc_21(h):
    c = Case("TC_21", "Kiểm tra từ chối file vượt giới hạn 50 MB của gói Free",
             "Phân tích giá trị biên (biên trên + 1)", UP_PRE, [f"content_length = {50 * MB + 1} (50 MB + 1 byte)"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    r = h.presign(cl, ws["id"], 50 * MB + 1)
    check(c, "Gửi POST presign-upload với content_length = 50 MB + 1 byte.",
          'API trả HTTP 413, detail bắt đầu bằng "File exceeds plan limit".', r, 413, "File exceeds plan limit")
    return c


def tc_22(h):
    c = Case("TC_22", "Kiểm tra từ chối kích thước file không hợp lệ (0, âm) và tên file rỗng",
             "Phân hoạch tương đương (lớp không hợp lệ)", UP_PRE,
             ["content_length = 0", "content_length = -1", 'filename = ""'])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    r = h.presign(cl, ws["id"], 0)
    check(c, "Gửi presign-upload với content_length = 0.", "API trả HTTP 422 (content_length phải > 0).", r, 422)
    r = h.presign(cl, ws["id"], -1)
    check(c, "Gửi presign-upload với content_length = -1.", "API trả HTTP 422.", r, 422)
    r = h.presign(cl, ws["id"], 1024, filename="")
    check(c, "Gửi presign-upload với filename rỗng.", "API trả HTTP 422.", r, 422)
    return c


def tc_23(h):
    c = Case("TC_23", "Kiểm tra giới hạn tổng dung lượng 500 MB của gói Free (biên đúng bằng và vượt 1 byte)",
             "Phân tích giá trị biên (tổng dung lượng)", UP_PRE + ["Workspace đã có dữ liệu chiếm 480 MB"],
             ["dung lượng đã dùng = 480 MB", f"content_length 1 = {20 * MB} (20 MB)", f"content_length 2 = {20 * MB + 1}"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    h.add_usage(ws["id"], 480 * MB)
    r = h.presign(cl, ws["id"], 20 * MB)
    check(c, "Gửi presign-upload với file 20 MB (tổng = 500 MB, đúng bằng giới hạn).",
          "API trả HTTP 201 (đúng giới hạn vẫn được chấp nhận).", r, 201)
    r = h.presign(cl, ws["id"], 20 * MB + 1)
    check(c, "Gửi presign-upload với file 20 MB + 1 byte (tổng vượt 500 MB 1 byte).",
          'API trả HTTP 413, detail bắt đầu bằng "Workspace storage limit".', r, 413, "Workspace storage limit")
    return c


def tc_24(h):
    c = Case("TC_24", "Kiểm tra tính idempotent: gửi lại cùng idempotency_key không tạo thêm run import",
             "Đoán lỗi (gửi trùng yêu cầu)", UP_PRE, ['idempotency_key = "same-key-1"', "content_length = 1024"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    r1 = h.presign(cl, ws["id"], 1024, idem="same-key-1", key="a")
    r2 = h.presign(cl, ws["id"], 1024, idem="same-key-1", key="a")
    check(c, "Gửi presign-upload lần 1 với idempotency_key = \"same-key-1\".", "API trả HTTP 201 kèm run_id.", r1, 201)
    same = r1.status_code == 201 and r2.status_code == 201 and r1.json()["run_id"] == r2.json()["run_id"]
    c.step("Gửi presign-upload lần 2 với cùng idempotency_key.", "API trả HTTP 201 và run_id trùng với lần 1.",
           show(r2) + f"; run_id trùng lần 1 = {same}", same)
    runs = cl.get(f"/workspaces/{ws['id']}/runs?kind=import")
    c.step("Gửi GET /runs?kind=import để đếm số run.", "Chỉ có đúng 1 run import.",
           show(runs) + f"; số run = {len(runs.json()) if runs.status_code == 200 else '?'}",
           runs.status_code == 200 and len(runs.json()) == 1)
    return c


def tc_25(h):
    c = Case("TC_25", "Kiểm tra xác nhận upload khi file chưa có trên staging hoặc run không tồn tại",
             "Chuyển trạng thái (pending_upload → queued không hợp lệ)", UP_PRE + ["Đã tạo run import ở trạng thái pending_upload"],
             ["run_id hợp lệ (chưa upload file)", "run_id ngẫu nhiên"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    run_id = h.presign(cl, ws["id"], 1024).json()["run_id"]
    r = cl.post(f"/workspaces/{ws['id']}/resources/{run_id}/confirm-upload")
    check(c, "Gửi confirm-upload khi chưa upload file.",
          'API trả HTTP 400 với detail = "Upload not found in staging".', r, 400, "Upload not found in staging")
    r = cl.post(f"/workspaces/{ws['id']}/resources/{uuid.uuid4()}/confirm-upload")
    check(c, "Gửi confirm-upload với run_id không tồn tại.",
          'API trả HTTP 404 với detail = "Import run not found".', r, 404, "Import run not found")
    r = cl.get(f"/workspaces/{ws['id']}/runs/{run_id}")
    check(c, "Kiểm tra run vẫn ở trạng thái pending_upload.", 'API trả HTTP 200, status = "pending_upload".', r, 200,
          also=r.json().get("status") == "pending_upload")
    return c


# ======================================================================================
# 5. RUN - chuyen trang thai, gia tri bien phan trang
# ======================================================================================
RUN_PRE = ["Người dùng đã đăng nhập, là chủ workspace"]


def _run_case(h, status):
    cl = h.client(h.user())
    ws = h.workspace(cl)
    return cl, ws, h.make_run(ws["id"], status)


def tc_26(h):
    c = Case("TC_26", "Kiểm tra hủy run đang ở hàng đợi (queued)", "Chuyển trạng thái (queued → cancelled)",
             RUN_PRE + ["Workspace có 1 run ở trạng thái queued"], ['status = "queued"'])
    cl, ws, run_id = _run_case(h, "queued")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    b = r.json() if r.status_code == 200 else {}
    c.step("Gửi POST /runs/{run_id}/cancel.", 'API trả HTTP 200; status = "cancelled" và cancelled_at khác null.',
           show(r) + f"; status = {b.get('status')!r}, cancelled_at có giá trị = {b.get('cancelled_at') is not None}",
           r.status_code == 200 and b.get("status") == "cancelled" and b.get("cancelled_at") is not None)
    return c


def tc_27(h):
    c = Case("TC_27", "Kiểm tra hủy run đang chạy (running)", "Chuyển trạng thái (running → cancelling)",
             RUN_PRE + ["Workspace có 1 run ở trạng thái running"], ['status = "running"'])
    cl, ws, run_id = _run_case(h, "running")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    check(c, "Gửi POST /runs/{run_id}/cancel.", 'API trả HTTP 200; status = "cancelling".', r, 200,
          also=r.json().get("status") == "cancelling")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{run_id}/cancel")
    check(c, "Gửi lại yêu cầu hủy lần 2 (idempotent).", 'API trả HTTP 200; status vẫn là "cancelling".', r, 200,
          also=r.json().get("status") == "cancelling")
    return c


def tc_28(h):
    c = Case("TC_28", "Kiểm tra không thể hủy run đã kết thúc (completed, failed, cancelled)",
             "Chuyển trạng thái (chuyển đổi không hợp lệ)", RUN_PRE + ["Workspace có 3 run ở trạng thái completed, failed, cancelled"],
             ['status = "completed" / "failed" / "cancelled"'])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    for st in ("completed", "failed", "cancelled"):
        rid = h.make_run(ws["id"], st)
        r = cl.post(f"/workspaces/{ws['id']}/runs/{rid}/cancel")
        check(c, f"Gửi POST /runs/{{run_id}}/cancel với run {st}.",
              f'API trả HTTP 409 với detail = "Run already {st}".', r, 409, f"Run already {st}")
    return c


def tc_29(h):
    c = Case("TC_29", "Kiểm tra truy xuất và hủy run không tồn tại", "Phân hoạch tương đương (id không tồn tại)",
             RUN_PRE, ["run_id = UUID ngẫu nhiên"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    rid = uuid.uuid4()
    r = cl.get(f"/workspaces/{ws['id']}/runs/{rid}")
    check(c, "Gửi GET /runs/{run_id} không tồn tại.", 'API trả HTTP 404 với detail = "Run not found".', r, 404, "Run not found")
    r = cl.post(f"/workspaces/{ws['id']}/runs/{rid}/cancel")
    check(c, "Gửi POST /runs/{run_id}/cancel không tồn tại.", 'API trả HTTP 404 với detail = "Run not found".', r, 404,
          "Run not found")
    return c


def tc_30(h):
    c = Case("TC_30", "Kiểm tra giá trị biên của tham số limit khi lấy lịch sử run (1..100)",
             "Phân tích giá trị biên", RUN_PRE + ["Quy định: limit từ 1 đến 100, mặc định 20; offset >= 0"],
             ["limit = 0, 1, 100, 101", "offset = -1"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    base = f"/workspaces/{ws['id']}/runs"
    for q, code, why in (("limit=0", 422, "dưới biên"), ("limit=1", 200, "biên dưới"), ("limit=100", 200, "biên trên"),
                         ("limit=101", 422, "trên biên"), ("offset=-1", 422, "offset âm")):
        r = cl.get(f"{base}?{q}")
        check(c, f"Gửi GET /runs?{q} ({why}).", f"API trả HTTP {code}.", r, code)
    return c


def tc_31(h):
    c = Case("TC_31", "Kiểm tra lọc lịch sử run theo trạng thái và loại", "Phân hoạch tương đương (bộ lọc)",
             RUN_PRE + ["Workspace có 3 run: queued (pipeline), completed (pipeline), completed (import)"],
             ["status = completed", "kind = import"])
    cl = h.client(h.user())
    ws = h.workspace(cl)
    h.make_run(ws["id"], "queued")
    h.make_run(ws["id"], "completed")
    h.make_run(ws["id"], "completed", kind="import")
    base = f"/workspaces/{ws['id']}/runs"
    r = cl.get(base)
    check(c, "Gửi GET /runs (không lọc).", "API trả HTTP 200 với 3 run.", r, 200, also=len(r.json()) == 3)
    r = cl.get(f"{base}?status=completed")
    check(c, "Gửi GET /runs?status=completed.", "API trả HTTP 200 với 2 run, tất cả completed.", r, 200,
          also=len(r.json()) == 2 and all(x["status"] == "completed" for x in r.json()))
    r = cl.get(f"{base}?status=completed&kind=import")
    check(c, "Gửi GET /runs?status=completed&kind=import.", "API trả HTTP 200 với đúng 1 run import.", r, 200,
          also=len(r.json()) == 1 and r.json()[0]["kind"] == "import")
    return c


# ======================================================================================
# 6. GOI CUOC
# ======================================================================================
def tc_32(h):
    c = Case("TC_32", "Kiểm tra thông tin gói cước mặc định của người dùng mới", "Phân hoạch tương đương (gói Free)",
             ["Người dùng đã đăng nhập, chưa mua gói nào", "Người dùng có 2 workspace"], ["tier = free"])
    cl = h.client(h.user())
    h.workspace(cl, "A")
    h.workspace(cl, "B")
    r = cl.get("/billing/subscription")
    b = r.json() if r.status_code == 200 else {}
    exp = {"tier": "free", "status": "active", "max_workspaces": 3, "workspace_count": 2,
           "max_resource_size_bytes": 50 * MB, "max_total_storage_bytes": 500 * MB, "storage_used_bytes": 0}
    c.step("Gửi GET /billing/subscription.",
           "API trả HTTP 200: tier = free, status = active, max_workspaces = 3, workspace_count = 2, "
           "giới hạn file 50 MB, tổng 500 MB, đã dùng 0 byte.",
           show(r) + "; " + ", ".join(f"{k} = {b.get(k)}" for k in exp) if b else show(r),
           r.status_code == 200 and all(b.get(k) == v for k, v in exp.items()))
    return c


def tc_33(h):
    c = Case("TC_33", "Kiểm tra tạo phiên thanh toán với gói không hợp lệ hoặc không có giá", "Phân hoạch tương đương (gói)",
             ["Người dùng đã đăng nhập (gói Free)"], ['tier = "abc"', 'tier = "free"'])
    cl = h.client(h.user())
    for tier in ("abc", "free"):
        r = cl.post("/billing/checkout-session", json={"tier": tier})
        check(c, f"Gửi POST /billing/checkout-session với tier = \"{tier}\".",
              f'API trả HTTP 400 với detail = "Unknown plan: {tier}".', r, 400, f"Unknown plan: {tier}")
    r = h.client().post("/billing/checkout-session", json={"tier": "pro"})
    check(c, "Gửi POST /billing/checkout-session khi chưa đăng nhập.", "API trả HTTP 401.", r, 401)
    return c


def tc_34(h):
    c = Case("TC_34", "Kiểm tra mở cổng quản lý thanh toán khi chưa có tài khoản thanh toán", "Đoán lỗi",
             ["Người dùng đã đăng nhập, chưa từng thanh toán (chưa có stripe_customer_id)"], ["endpoint = POST /billing/portal-session"])
    r = h.client(h.user()).post("/billing/portal-session")
    check(c, "Gửi POST /billing/portal-session.", 'API trả HTTP 400 với detail = "No billing account found".', r, 400,
          "No billing account found")
    return c


def tc_35(h):
    c = Case("TC_35", "Kiểm tra webhook Stripe từ chối request có chữ ký không hợp lệ", "Đoán lỗi (bảo mật)",
             ["Hệ thống đang chạy; endpoint webhook công khai (không cần đăng nhập)"],
             ['body = "{}"', 'header stripe-signature = "bad"'])
    r = h.client().post("/billing/webhook/stripe", content=b"{}", headers={"stripe-signature": "bad"})
    check(c, "Gửi POST /billing/webhook/stripe với chữ ký sai.",
          'API trả HTTP 400, detail bắt đầu bằng "Webhook error".', r, 400, "Webhook error")
    r = h.client().post("/billing/webhook/stripe", content=b"{}")
    check(c, "Gửi POST /billing/webhook/stripe không có header stripe-signature.",
          'API trả HTTP 400, detail bắt đầu bằng "Webhook error".', r, 400, "Webhook error")
    return c


# ======================================================================================
# 7. E2E (Playwright) - thiet ke san, chua thuc thi tu dong
# ======================================================================================
def _e2e(cid, desc, prereqs, data, steps):
    c = Case(cid, desc, "Use case testing (E2E)", prereqs, data)
    for d, e in steps:
        c.step(d, e, "Chưa thực hiện (cần chạy kịch bản Playwright trên môi trường docker-compose).", False, executed=False)
    return c


def tc_36(h):
    return _e2e("TC_36", "E2E: Đăng nhập và tạo workspace mới thành công",
                ["Hệ thống chạy đủ (client, API, Postgres, Redis)", "Có tài khoản test, cookie access_token hợp lệ"],
                ['name = "Báo cáo doanh thu"'],
                [("Mở trang chủ khi đã đăng nhập.", "Hiển thị giao diện ứng dụng và danh sách workspace."),
                 ("Chọn tạo workspace mới, nhập tên và xác nhận.", "Workspace mới xuất hiện trong danh sách."),
                 ("Mở workspace vừa tạo.", "Trang trình soạn thảo (editor) hiển thị canvas trống.")])


def tc_37(h):
    return _e2e("TC_37", "E2E: Import file CSV và xem trước dữ liệu",
                ["Đã đăng nhập, đã có workspace", "Có file sample_products.csv"], ['file = "sample_products.csv"'],
                [("Mở hộp thoại Import, chọn file sample_products.csv và xác nhận.", "Tiến trình upload hoàn tất, run import chuyển sang completed."),
                 ("Mở danh sách resource.", "Resource vừa import xuất hiện trong danh sách."),
                 ("Chọn resource để xem trước.", "Bảng dữ liệu hiển thị đúng số dòng và các cột của file.")])


def tc_38(h):
    return _e2e("TC_38", "E2E: Dựng pipeline trên canvas, lưu và chạy thành công",
                ["Đã đăng nhập, workspace đã có resource từ file CSV", "Worker đang chạy"], ["pipeline: đọc resource → lọc dòng → ghi kết quả"],
                [("Kéo các node từ palette vào canvas và nối với nhau.", "Các node và cạnh nối hiển thị đúng."),
                 ("Lưu workflow, tải lại trang.", "Workflow được giữ nguyên sau khi tải lại."),
                 ("Chạy workflow và theo dõi tiến trình.", "Tiến trình cập nhật realtime, run kết thúc ở trạng thái completed."),
                 ("Mở lịch sử run.", "Run vừa chạy xuất hiện cùng dòng thời gian sự kiện.")])


def tc_39(h):
    return _e2e("TC_39", "E2E: Export kết quả và hủy một run đang chạy",
                ["Đã đăng nhập, workspace có resource kết quả", "Có một run đang chạy"], ['format = "csv"'],
                [("Chọn export resource kết quả với định dạng CSV.", "Run export hoàn tất và xuất hiện liên kết tải xuống."),
                 ("Tải file về và mở kiểm tra.", "Nội dung file khớp dữ liệu resource."),
                 ("Bấm hủy trên một run đang chạy.", "Run chuyển sang cancelling rồi cancelled.")])


CASES = [globals()[f"tc_{i:02d}"] for i in range(1, 40)]
