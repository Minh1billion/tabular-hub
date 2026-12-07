import argparse
import hashlib
import importlib.util
import json
import os
import random
import re
import shutil
import statistics as st
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

HERE = Path(__file__).resolve()
DB_BASE, DB_PERF = "cmp_base", "cmp_perf"
GITHUB_URL = "https://github.com/Minh1billion/tabular-hub"

ENV_DEFAULTS = {
    "JWT_SECRET": "x",
    "SESSION_SECRET": "x",
    "GOOGLE_CLIENT_ID": "x",
    "GOOGLE_CLIENT_SECRET": "x",
    "GITHUB_CLIENT_ID": "x",
    "GITHUB_CLIENT_SECRET": "x",
    "OAUTH_REDIRECT_BASE_URL": "http://t",
    "FRONTEND_URL": "http://t",
    "ENGINE_BACKEND": "local",
    "STRIPE_SECRET_KEY": "x",
    "STRIPE_WEBHOOK_SECRET": "x",
    "STRIPE_PUBLISHABLE_KEY": "x",
    "STRIPE_PRICE_ID_PRO": "x",
    "STRIPE_PRICE_ID_TEAM": "x",
}

METRICS = [
    "list_runs (largest ws, limit 20)",
    "list_runs?kind=export",
    "list_workspaces (user, many ws)",
    "count_owned_workspaces",
    "GET workspace (touch)",
    "checkout + SELECT 1",
]


def sa_url(url):
    return re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql+psycopg2://", url)


def libpq_url(url):
    return re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql://", url)


def with_db(url, dbname):
    return urlunsplit(urlsplit(url)._replace(path="/" + dbname))


def mask(url):
    return re.sub(r":[^:@/]*@", ":***@", url)


def _w_import():
    from app.auth import models as _a  # noqa: F401
    from app.workspace import models as _w, service as ws_service  # noqa: F401
    from app.run import models as _r0, service as run_service  # noqa: F401
    from app.billing import models as _b, service as billing_service  # noqa: F401
    from app.resources import models as _r  # noqa: F401
    from app.database import Base, engine, SessionLocal

    return Base, engine, SessionLocal, ws_service, run_service, billing_service


def worker_seed(cfg):
    from sqlalchemy import insert

    Base, engine, _s, _ws, _rs, _bs = _w_import()
    from app.auth.models import User
    from app.workspace.models import Workspace, WorkspaceMember
    from app.run.models import Run

    scale = cfg["scale"]
    rnd = random.Random(42)
    now = datetime.now(timezone.utc)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)

    def spec():
        nodes = [
            {
                "id": f"n{i}",
                "type": rnd.choice(["read_csv", "filter", "join", "groupby", "write"]),
                "params": {
                    "expr": "".join(rnd.choices("abcdef0123456789", k=60)),
                    "cols": ["".join(rnd.choices("abcdefghij", k=8)) for _ in range(6)],
                },
            }
            for i in range(14)
        ]
        return {
            "nodes": nodes,
            "edges": [[f"n{i}", f"n{i + 1}"] for i in range(13)],
            "staging_key": uuid.uuid4().hex,
        }

    n_users = max(30, int(300 * scale))
    n_ws = max(120, int(3000 * scale))
    n_big = max(10, int(40 * scale)) if scale < 1 else 40
    hot_n = max(500, int(15000 * scale))
    mid_n = max(40, int(400 * scale))
    small_n = max(3, int(23 * scale))

    users = [uuid.uuid4() for _ in range(n_users)]
    with engine.begin() as c:
        c.execute(
            insert(User.__table__),
            [dict(id=u, email=f"{u.hex}@t.invalid", display_name="u", created_at=now) for u in users],
        )

    ws_rows = []
    spec_kb = cfg.get("spec_kb", 0)
    block = "".join(rnd.choices("abcdef0123456789", k=1024))
    for i in range(n_ws):
        owner = users[0] if i < n_big else rnd.choice(users[1:])
        t = now - timedelta(seconds=rnd.randint(0, 86400 * 90))
        ws_spec = {"nodes": [], "blob": block * spec_kb} if (spec_kb and i < n_big) else None
        ws_rows.append(
            dict(
                id=uuid.uuid4(),
                name=f"w{i}",
                owner_id=owner,
                spec=ws_spec,
                spec_version=0,
                created_at=t,
                updated_at=t,
            )
        )
    with engine.begin() as c:
        c.execute(insert(Workspace.__table__), ws_rows)
        mem = set()
        while len(mem) < min(2000, n_ws):
            mem.add((rnd.choice(ws_rows)["id"], rnd.choice(users)))
        c.execute(
            insert(WorkspaceMember.__table__),
            [
                dict(id=uuid.uuid4(), workspace_id=w, user_id=u, role="member", created_at=now)
                for w, u in mem
            ],
        )

    wids = [r["id"] for r in ws_rows]
    plan = [(wids[0], hot_n)] + [(w, mid_n) for w in wids[1:n_big]] + [(w, small_n) for w in wids[n_big:]]
    total = 0
    batch = []

    def flush():
        nonlocal batch
        if batch:
            with engine.begin() as c:
                c.execute(insert(Run.__table__), batch)
            batch = []

    for w, n in plan:
        for _ in range(n):
            t = now - timedelta(seconds=rnd.randint(0, 86400 * 365))
            batch.append(
                dict(
                    id=uuid.uuid4(),
                    workspace_id=w,
                    kind=rnd.choices(["pipeline", "import", "export"], [60, 25, 15])[0],
                    spec=spec(),
                    status=rnd.choice(["succeeded", "failed", "queued"]),
                    idempotency_key=uuid.uuid4().hex,
                    attempt=1,
                    created_at=t,
                    updated_at=t,
                )
            )
            total += 1
            if len(batch) >= 2000:
                flush()
    flush()
    print(json.dumps({"runs": total, "workspaces": n_ws, "users": n_users}))


def _pct(xs, p):
    xs = sorted(xs)
    return xs[max(0, int(len(xs) * p) - 1)]


def _timeit(fn, n, warm=10):
    for _ in range(warm):
        fn()
    xs = []
    for _ in range(n):
        t = time.perf_counter()
        fn()
        xs.append((time.perf_counter() - t) * 1000)
    return {"median_ms": round(st.median(xs), 3), "p95_ms": round(_pct(xs, 0.95), 3)}


def worker_bench(cfg):
    from sqlalchemy import event, text

    Base, engine, SessionLocal, ws_service, run_service, billing_service = _w_import()
    from app.workspace.models import Workspace
    from app.run.schemas import RunRead

    with engine.connect() as c:
        hot, u0 = c.execute(
            text(
                "select r.workspace_id, w.owner_id from runs r join workspaces w on w.id=r.workspace_id "
                "group by r.workspace_id, w.owner_id order by count(*) desc limit 1"
            )
        ).one()
        touch_id = c.execute(
            text(
                "select id from workspaces where owner_id=:u and id<>:h and deleted_at is null "
                "order by id limit 1"
            ),
            {"u": u0, "h": hot},
        ).scalar()
        sample_users = [
            r[0]
            for r in c.execute(
                text("select owner_id from workspaces group by owner_id order by md5(owner_id::text) limit 20")
            )
        ]
    HOT, U0, TOUCH = uuid.UUID(str(hot)), uuid.UUID(str(u0)), uuid.UUID(str(touch_id))
    sample_users = [U0] + [uuid.UUID(str(u)) for u in sample_users]

    h_runs = hashlib.sha256()
    h_ws = hashlib.sha256()
    with SessionLocal() as db:
        ids = [str(r.id) for r in run_service.list_runs(db, workspace_id=HOT, kind=None, limit=50)]
        h_runs.update(json.dumps(ids).encode())
    dump_ws = []
    for u in sample_users:
        with SessionLocal() as db:
            items = ws_service.list_workspaces(db, user_id=u)
            d = sorted(
                (i.model_dump(mode="json", exclude={"updated_at", "spec"}) for i in items),
                key=lambda x: x["id"],
            )
            h_ws.update(json.dumps(d, sort_keys=True).encode())
            dump_ws.append({"user": str(u), "items": d})
    if os.environ.get("CMP_DUMP_DIR"):
        Path(os.environ["CMP_DUMP_DIR"], f"{os.environ.get('CMP_TAG', 'run')}_ws_{h_ws.hexdigest()[:16]}.json").write_text(
            json.dumps(dump_ws, sort_keys=True, indent=1), encoding="utf-8"
        )
    out = {
        "sha_runs": h_runs.hexdigest()[:16],
        "sha_ws": h_ws.hexdigest()[:16],
        "pool": f"{engine.pool.size()}+{engine.pool._max_overflow}, timeout={engine.pool.timeout()}s",
    }

    def list_runs(kind=None):
        def f():
            with SessionLocal() as db:
                rows = run_service.list_runs(db, workspace_id=HOT, kind=kind, limit=20)
                [RunRead.model_validate(r) for r in rows]

        return f

    def list_ws():
        with SessionLocal() as db:
            [i.model_dump_json() for i in ws_service.list_workspaces(db, user_id=U0)]

    def count_owned():
        with SessionLocal() as db:
            billing_service.count_owned_workspaces(db, U0)

    cnt = {"stmts": 0, "commits": 0}

    @event.listens_for(engine, "before_cursor_execute")
    def _s_hook(*a):
        cnt["stmts"] += 1

    @event.listens_for(engine, "commit")
    def _c_hook(*a):
        cnt["commits"] += 1

    def get_ws():
        with SessionLocal() as db:
            w = db.get(Workspace, TOUCH)
            ws_service.touch_workspace(db, w)
            ws_service.to_read(w, "owner")

    def ping():
        with engine.connect() as c:
            c.execute(text("select 1"))

    k = cfg.get("iters", 1.0)
    out[METRICS[0]] = _timeit(list_runs(), int(400 * k))
    out[METRICS[1]] = _timeit(list_runs("export"), int(400 * k))
    out[METRICS[2]] = _timeit(list_ws, max(20, int(60 * k)), warm=5)
    out[METRICS[3]] = _timeit(count_owned, int(400 * k))
    n_touch = int(600 * k)
    cnt.update(stmts=0, commits=0)
    out[METRICS[4]] = _timeit(get_ws, n_touch)
    total = n_touch + 10
    out[METRICS[4]]["sql_per_req"] = round(cnt["stmts"] / total, 2)
    out[METRICS[4]]["commit_per_req"] = round(cnt["commits"] / total, 3)
    out[METRICS[5]] = _timeit(ping, int(1500 * k), warm=50)
    print(json.dumps(out))


def worker_pool(cfg):
    from sqlalchemy import text
    from sqlalchemy.exc import TimeoutError as PoolTimeout

    Base, engine, SessionLocal, *_ = _w_import()
    n, hold = cfg["n"], cfg["hold"]
    res = []
    lock = threading.Lock()

    def work():
        t = time.perf_counter()
        try:
            with SessionLocal() as db:
                db.execute(text("select pg_sleep(:s)"), {"s": hold})
            r = ("ok", time.perf_counter() - t)
        except PoolTimeout:
            r = ("timeout", time.perf_counter() - t)
        with lock:
            res.append(r)

    with SessionLocal() as db:
        db.execute(text("select 1"))
    t0 = time.perf_counter()
    threads = [threading.Thread(target=work) for _ in range(n)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    wall = time.perf_counter() - t0
    ok = sorted(x[1] for x in res if x[0] == "ok")
    bad = sorted(x[1] for x in res if x[0] != "ok")
    print(
        json.dumps(
            {
                "capacity": engine.pool.size() + engine.pool._max_overflow,
                "timeout_s": engine.pool.timeout(),
                "ok": len(ok),
                "failed": len(bad),
                "ok_p50_s": round(st.median(ok), 2) if ok else None,
                "ok_max_s": round(max(ok), 2) if ok else None,
                "fail_after_s": round(st.median(bad), 2) if bad else None,
                "wall_s": round(wall, 2),
            }
        )
    )


def find_repo_root(p):
    skip = {"node_modules", ".git", "__pycache__", ".venv", "venv"}
    level = [p]
    for _ in range(4):
        for root in level:
            if (root / "server" / "app").is_dir():
                return root
        level = [c for r in level if r.is_dir() for c in r.iterdir() if c.is_dir() and c.name not in skip]
    raise SystemExit(f"Could not find 'server/app' under {p}")


def project_root():
    for cand in (Path.cwd(), HERE.parent, HERE.parent.parent):
        if (cand / "server" / "app").is_dir():
            return cand
    return None


def git(*a, cwd=None):
    return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True)


def remote_url(root):
    if root is not None and (root / ".git").exists():
        r = git("remote", "get-url", "origin", cwd=root)
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout.strip()
    return GITHUB_URL


def clone_base(root, ref, local, dst):
    sources = []
    if local and root is not None:
        sources.append(("local repo", str(root)))
    else:
        sources.append(("remote", remote_url(root)))
        if root is not None:
            sources.append(("local repo (remote unavailable)", str(root)))
    target = ref[len("origin/"):] if ref.startswith("origin/") else ref
    last = ""
    for label, src in sources:
        r = git("clone", "--quiet", src, str(dst))
        if r.returncode == 0:
            r = git("checkout", "--quiet", target, cwd=dst)
        if r.returncode == 0:
            info = git("log", "-1", "--format=%h %s", cwd=dst).stdout.strip()
            print(f"Base: {label}, ref '{ref}' -> {info}")
            return
        last = r.stderr.strip()
        shutil.rmtree(dst, ignore_errors=True)
    raise SystemExit(f"Could not prepare base ref '{ref}': {last}")


def resolve_trees(args, tmp):
    root = project_root()
    if args.perf:
        perf = Path(args.perf).expanduser().resolve()
        if perf.suffix.lower() == ".zip":
            dst = tmp / "perf_zip"
            with zipfile.ZipFile(perf) as z:
                z.extractall(dst)
            perf = dst
    elif root is not None:
        perf = root
    else:
        raise SystemExit("Run this from the project root or pass --perf")
    if args.base:
        base = Path(args.base).expanduser().resolve()
    else:
        base = tmp / "base_clone"
        clone_base(root if root is not None else find_repo_root(perf), args.base_ref, args.base_local, base)
    return find_repo_root(base), find_repo_root(perf)


def default_admin_url():
    for key in ("BENCH_ADMIN_URL", "DATABASE_URL"):
        if os.environ.get(key):
            return with_db(os.environ[key], "postgres")
    root = project_root()
    for env_file in ([root / ".env", root / "server" / ".env"] if root else []):
        if env_file.is_file():
            m = re.search(r"^DATABASE_URL\s*=\s*['\"]?([^'\"\r\n]+)", env_file.read_text(errors="ignore"), re.M)
            if m:
                return with_db(m.group(1).strip(), "postgres")
    return "postgresql://postgres:pw@localhost:5432/postgres"


def run_worker(mode, tree, db, admin_url, tmp, **cfg):
    env = dict(os.environ)
    for k, v in ENV_DEFAULTS.items():
        env.setdefault(k, v)
    env["ENGINE_STORAGE_ROOT"] = str(tmp / "engine")
    env["DATABASE_URL"] = sa_url(with_db(admin_url, db))
    env["PYTHONPATH"] = str(tree / "server") + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTHONWARNINGS"] = "ignore"
    env["CMP_CFG"] = json.dumps(cfg)
    wd = tmp / "cwd"
    wd.mkdir(exist_ok=True)
    p = subprocess.run(
        [sys.executable, str(HERE), "--worker", mode],
        cwd=wd,
        env=env,
        capture_output=True,
        text=True,
    )
    lines = [l for l in p.stdout.splitlines() if l.startswith("{")]
    if p.returncode != 0 or not lines:
        sys.stderr.write(f"\n[worker {mode} failed]\n{p.stderr[-2500:]}\n")
        raise SystemExit(1)
    return json.loads(lines[-1])


def admin_exec(admin_url, sql, params=None, fetch=False):
    import psycopg2

    conn = psycopg2.connect(libpq_url(admin_url))
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall() if fetch else None
    finally:
        conn.close()


def kill_sessions(admin_url, name):
    admin_exec(
        admin_url,
        "select pg_terminate_backend(pid) from pg_stat_activity where datname=%s and pid<>pg_backend_pid()",
        (name,),
        fetch=True,
    )


def drop_db(admin_url, name):
    kill_sessions(admin_url, name)
    admin_exec(admin_url, f'DROP DATABASE IF EXISTS "{name}"')


def apply_new_migrations(base, perf, url):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine

    bdir = base / "server" / "alembic" / "versions"
    pdir = perf / "server" / "alembic" / "versions"
    existing = set(os.listdir(bdir)) if bdir.is_dir() else set()
    new = sorted(f for f in os.listdir(pdir) if f.endswith(".py") and f not in existing) if pdir.is_dir() else []
    mods = {}
    for f in new:
        spec = importlib.util.spec_from_file_location("mig_" + f[:-3], pdir / f)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        mods[m.revision] = m
    ordered = []
    done = set()
    while len(ordered) < len(mods):
        for rev, m in mods.items():
            if rev not in done and (m.down_revision not in mods or m.down_revision in done):
                ordered.append(m)
                done.add(rev)
    eng = create_engine(sa_url(url))
    with eng.begin() as c:
        with Operations.context(MigrationContext.configure(c)):
            for m in ordered:
                m.upgrade()
    eng.dispose()
    return [m.revision for m in ordered]


def phase_seed(args, base, perf, tmp):
    import psycopg2

    print(
        f"[seed] creating {DB_BASE} with the base schema and loading data "
        f"(scale={args.scale}, spec={args.spec_kb}KB) ...",
        flush=True,
    )
    for d in (DB_PERF, DB_BASE):
        drop_db(args.admin_url, d)
    admin_exec(args.admin_url, f'CREATE DATABASE "{DB_BASE}"')
    t = time.time()
    info = run_worker("seed", base, DB_BASE, args.admin_url, tmp, scale=args.scale, spec_kb=args.spec_kb)
    print(
        f"       {info['runs']:,} runs, {info['workspaces']:,} workspaces, "
        f"{info['users']} users ({time.time() - t:.0f}s)"
    )
    kill_sessions(args.admin_url, DB_BASE)
    admin_exec(args.admin_url, f'CREATE DATABASE "{DB_PERF}" TEMPLATE "{DB_BASE}"')
    revs = apply_new_migrations(base, perf, with_db(args.admin_url, DB_PERF))
    if revs:
        print(f"       applied perf migrations to {DB_PERF}: {', '.join(revs)}")
    else:
        print("       WARNING: perf tree has no new migration, both databases are identical")
    for d in (DB_BASE, DB_PERF):
        conn = psycopg2.connect(libpq_url(with_db(args.admin_url, d)))
        conn.autocommit = True
        conn.cursor().execute("ANALYZE")
        conn.close()


def explain(args, dbname):
    import psycopg2

    conn = psycopg2.connect(libpq_url(with_db(args.admin_url, dbname)))
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute("select workspace_id from runs group by workspace_id order by count(*) desc limit 1")
    hot = cur.fetchone()[0]
    sql = (
        "EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) "
        "SELECT * FROM runs WHERE workspace_id=%s ORDER BY created_at DESC LIMIT 20"
    )
    lines = []
    for _ in range(3):
        cur.execute(sql, (hot,))
        lines = [r[0] for r in cur.fetchall()]
    conn.close()
    txt = "\n".join(lines)
    node = next(
        (n for n in ("Index Scan Backward", "Index Scan", "Bitmap Heap Scan", "Seq Scan") if n in txt),
        "?",
    )
    ex = re.search(r"Execution Time: ([\d.]+) ms", txt)
    bf = re.search(r"Buffers: shared hit=(\d+)(?: read=(\d+))?", txt)
    return {
        "scan": node,
        "exec_ms": float(ex.group(1)) if ex else None,
        "buffers": int(bf.group(1)) + int(bf.group(2) or 0) if bf else None,
    }


def delta(a, b):
    return f"{(b - a) / a * 100:+.0f}%" if a else "n/a"


def phase_bench(args, base, perf, tmp, report):
    combos = [
        ("BASE", base, DB_BASE),
        ("PERF", perf, DB_BASE),
        ("BASE", base, DB_PERF),
        ("PERF", perf, DB_PERF),
    ]
    res = {}
    for i, (lab, tree, db) in enumerate(combos, 1):
        key = f"code={lab} | db={'indexed' if db == DB_PERF else 'no new indexes'}"
        print(f"[bench {i}/4] {key} ...", flush=True)
        res[key] = run_worker("bench", tree, db, args.admin_url, tmp, iters=args.iters)
    k_bb, k_pb, k_bp, k_pp = list(res)
    report["bench"] = res

    w = 36
    line = "=" * 100
    print("\n" + line)
    print("MAIN RESULT: BASE (base code + base DB) vs PERF (perf code + migrated DB)   [median ms | p95 ms]")
    print(line)
    print(f"{'metric':{w}}{'BASE':>20}{'PERF':>20}{'change (median)':>22}")
    for m in METRICS:
        a, b = res[k_bb][m], res[k_pp][m]
        print(
            f"{m:{w}}{str(a['median_ms']) + ' | ' + str(a['p95_ms']):>20}"
            f"{str(b['median_ms']) + ' | ' + str(b['p95_ms']):>20}"
            f"{delta(a['median_ms'], b['median_ms']):>22}"
        )
    a, b = res[k_bb][METRICS[4]], res[k_pp][METRICS[4]]
    print(
        f"\nGET workspace: SQL/request {a['sql_per_req']} -> {b['sql_per_req']}, "
        f"commits/request {a['commit_per_req']} -> {b['commit_per_req']}"
    )
    print(f"Pool: BASE {res[k_bb]['pool']}   |   PERF {res[k_pp]['pool']}")

    print("\n" + "-" * 100)
    print("ABLATION (median ms): code-only and index-only contributions")
    print("-" * 100)
    hdr = ["BASE code/base DB", "PERF code/base DB", "BASE code/idx DB", "PERF code/idx DB"]
    print(f"{'metric':{w}}" + "".join(f"{h:>19}" for h in hdr))
    for m in METRICS:
        print(f"{m:{w}}" + "".join(f"{res[k][m]['median_ms']:>19}" for k in (k_bb, k_pb, k_bp, k_pp)))
    print("  'PERF code/base DB' isolates the code changes; 'BASE code/idx DB' isolates the indexes.")

    print("\n" + "-" * 100)
    print("RESULT CORRECTNESS (hash of list_runs + list_workspaces for 21 users, spec field excluded)")
    print("-" * 100)
    same_runs = res[k_bp]["sha_runs"] == res[k_pp]["sha_runs"]
    same_ws = res[k_bp]["sha_ws"] == res[k_pp]["sha_ws"]
    for name, key, same in (("list_runs ids", "sha_runs", same_runs), ("list_workspaces data", "sha_ws", same_ws)):
        print(
            f"{name:22}BASE code {res[k_bp][key]} vs PERF code {res[k_pp][key]} -> "
            f"{'IDENTICAL' if same else 'DIFFERENT'}"
        )
    if not (same_runs and same_ws):
        print("A difference usually means the base is not the commit this branch started from.")
        print("Check the 'Base:' line at the top, or use --base-ref / --base-local.")
    report["results_identical"] = same_runs and same_ws

    print("\n" + "-" * 100)
    print("EXPLAIN ANALYZE: SELECT * FROM runs WHERE workspace_id=<hot> ORDER BY created_at DESC LIMIT 20")
    print("-" * 100)
    ex = {}
    for d, lab in ((DB_BASE, "base DB (no new indexes)"), (DB_PERF, "perf DB (indexed)")):
        ex[lab] = explain(args, d)
        print(f"{lab:28}scan={ex[lab]['scan']:<22} exec={ex[lab]['exec_ms']} ms   buffers={ex[lab]['buffers']}")
    report["explain"] = ex


def diff_ws_dumps(out_dir, tag, base_sha, perf_sha):
    fa = out_dir / f"{tag}_ws_{base_sha}.json"
    fb = out_dir / f"{tag}_ws_{perf_sha}.json"
    print("\n" + "-" * 100)
    print("DIFF list_workspaces: BASE code vs PERF code (field level)")
    print("-" * 100)
    if not (fa.is_file() and fb.is_file()):
        print(f"dump files not found in {out_dir}")
        return
    a, b = json.loads(fa.read_text(encoding="utf-8")), json.loads(fb.read_text(encoding="utf-8"))
    n = 0
    for ua, ub in zip(a, b):
        if ua["user"] != ub["user"]:
            print("different user order:", ua["user"], ub["user"])
            n += 1
            continue
        ia = {x["id"]: x for x in ua["items"]}
        ib = {x["id"]: x for x in ub["items"]}
        if ia.keys() != ib.keys():
            print(f"user {ua['user']}: workspace set differs ({len(ia)} vs {len(ib)})")
            n += 1
            continue
        for k in ia:
            for f in sorted(set(ia[k]) | set(ib[k])):
                va, vb = ia[k].get(f, "<missing>"), ib[k].get(f, "<missing>")
                if va != vb:
                    n += 1
                    if n <= 8:
                        print(f"user {ua['user']} ws {k} field '{f}': {str(va)[:80]} -> {str(vb)[:80]}")
    print(f"total differences: {n}")


def phase_pool(args, base, perf, tmp, report):
    line = "=" * 100
    print("\n" + line)
    print("CONNECTION POOL: N concurrent requests, each holds one connection for `hold` seconds")
    print(line)
    out = {}
    for n, hold in ((100, 1.0), (100, 3.0)):
        print(f"\n{n} requests, each holding a connection for {hold}s")
        print(f"  {'':6}{'pool':>10}{'timeout':>9}{'ok':>5}{'fail':>6}{'p50':>8}{'max ok':>8}{'fail at':>9}{'total':>8}")
        for lab, tree in (("BASE", base), ("PERF", perf)):
            r = run_worker("pool", tree, DB_PERF, args.admin_url, tmp, n=n, hold=hold)
            out[f"{lab} n={n} hold={hold}"] = r
            fail_at = f"{r['fail_after_s']}s" if r["fail_after_s"] else "-"
            print(
                f"  {lab:6}{r['capacity']:>10}{str(r['timeout_s']) + 's':>9}{r['ok']:>5}{r['failed']:>6}"
                f"{str(r['ok_p50_s']) + 's':>8}{str(r['ok_max_s']) + 's':>8}{fail_at:>9}{str(r['wall_s']) + 's':>8}"
            )
    print("\n  fail = pool timeout (the API would return 503 instead of queuing requests for up to 30s)")
    report["pool"] = out


def main():
    ap = argparse.ArgumentParser(description="Benchmark: base repository vs perf version")
    ap.add_argument("--perf", help="perf repository directory or .zip file (default: current project)")
    ap.add_argument("--base", help="base repository directory (default: clone of --base-ref)")
    ap.add_argument("--base-ref", default="main", help="git ref used as the base version (default: main)")
    ap.add_argument(
        "--base-local",
        action="store_true",
        help="take the base from the local repository instead of the remote (needed for HEAD or local-only branches)",
    )
    ap.add_argument(
        "--admin-url",
        default=None,
        help="PostgreSQL URL with CREATE DATABASE permission (default: BENCH_ADMIN_URL, DATABASE_URL or .env)",
    )
    ap.add_argument("--scale", type=float, default=1.0, help="dataset size, 1.0 is about 100k runs")
    ap.add_argument(
        "--spec-kb",
        type=int,
        default=0,
        help="size in KB of the spec stored in each workspace of the heaviest user (0 keeps specs empty)",
    )
    ap.add_argument("--iters", type=float, default=1.0, help="iteration multiplier, lower is faster")
    ap.add_argument("--phase", default="all", choices=["all", "seed", "bench", "pool"])
    ap.add_argument("--skip-pool", action="store_true", help="skip the connection pool test")
    ap.add_argument("--keep-db", action="store_true", help="do not drop the benchmark databases at the end")
    ap.add_argument("--tag", default="run", help="label used for output files in ./bench_out (e.g. 1_last-run)")
    ap.add_argument("--worker", help=argparse.SUPPRESS)
    args = ap.parse_args()

    if args.worker:
        cfg = json.loads(os.environ.get("CMP_CFG", "{}"))
        {"seed": worker_seed, "bench": worker_bench, "pool": worker_pool}[args.worker](cfg)
        return
    if not args.admin_url:
        args.admin_url = default_admin_url()
    out_dir = Path("bench_out").resolve()
    out_dir.mkdir(exist_ok=True)
    os.environ["CMP_DUMP_DIR"] = str(out_dir)
    os.environ["CMP_TAG"] = args.tag

    tmp = Path(tempfile.mkdtemp(prefix="cmp_perf_"))
    report = {"scale": args.scale, "when": datetime.now().isoformat(timespec="seconds")}
    try:
        base, perf = resolve_trees(args, tmp)
        print(f"BASE: {base}\nPERF: {perf}\nPostgreSQL: {mask(args.admin_url)}\n")
        if args.phase in ("all", "seed"):
            phase_seed(args, base, perf, tmp)
        if args.phase in ("all", "bench"):
            phase_bench(args, base, perf, tmp, report)
            if report.get("results_identical") is False:
                b = report["bench"]
                keys = list(b)
                diff_ws_dumps(out_dir, args.tag, b[keys[2]]["sha_ws"], b[keys[3]]["sha_ws"])
        if args.phase in ("all", "pool") and not args.skip_pool:
            phase_pool(args, base, perf, tmp, report)
        (out_dir / f"{args.tag}.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"\nWrote {out_dir / (args.tag + '.json')}")
    finally:
        if not args.keep_db and args.phase in ("all", "pool"):
            try:
                for d in (DB_PERF, DB_BASE):
                    drop_db(args.admin_url, d)
            except Exception:
                pass
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
