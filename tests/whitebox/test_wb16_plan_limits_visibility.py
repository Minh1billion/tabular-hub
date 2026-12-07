import re
from pathlib import Path

from app.billing import plans, service
from app.billing.schemas import PlanRead, SubscriptionRead

README = Path(__file__).resolve().parents[2] / "README.md"


def fmt(n):
    return f"{n // plans.GB} GB" if n % plans.GB == 0 else f"{n // plans.MB} MB"


def readme_rows():
    text = README.read_text(encoding="utf-8")
    section = text[text.index("## Plans and usage limits"):]
    rows = {}
    for line in section.splitlines():
        m = re.match(r"\|\s*\*\*(\w+)\*\*\s*\|(.+)\|\s*$", line)
        if m:
            rows[m.group(1).lower()] = [c.strip() for c in m.group(2).split("|")]
    return rows


def test_wb_tc_01_public_limits_expose_every_enforced_limit(monkeypatch):
    monkeypatch.setattr(service.settings, "RUN_MEMORY_CEILING_MB", 0)
    exposed = service.public_limits(plans.PLAN_LIMITS["pro"])
    assert set(exposed) <= set(PlanRead.model_fields)
    assert set(exposed) <= set(SubscriptionRead.model_fields)
    assert set(exposed) == {k for k in plans.PLAN_LIMITS["pro"] if k != "stripe_price_id"}


def test_wb_tc_02_public_limits_apply_run_memory_ceiling(monkeypatch):
    monkeypatch.setattr(service.settings, "RUN_MEMORY_CEILING_MB", 512)
    assert service.public_limits(plans.PLAN_LIMITS["team"])["max_run_memory_bytes"] == 512 * plans.MB


def test_wb_tc_03_list_plans_include_all_limits(monkeypatch):
    monkeypatch.setattr(service.settings, "RUN_MEMORY_CEILING_MB", 0)
    price = type("P", (), {
        "product": type("Pr", (), {"name": "Paid"})(),
        "unit_amount": 1000,
        "currency": "usd",
        "recurring": type("R", (), {"interval": "month"})(),
    })()
    monkeypatch.setattr(service.stripe.Price, "retrieve", lambda *a, **k: price)
    monkeypatch.setitem(plans.PLAN_LIMITS["pro"], "stripe_price_id", "price_pro")
    monkeypatch.setitem(plans.PLAN_LIMITS["team"], "stripe_price_id", "price_team")
    for item in service.list_plans():
        PlanRead(**item)
        for key in ("max_active_runs", "max_run_memory_bytes", "max_export_bytes"):
            assert item[key] == plans.PLAN_LIMITS[item["tier"]][key]


def test_wb_tc_04_readme_table_matches_plan_limits():
    rows = readme_rows()
    assert set(rows) == set(plans.PLAN_LIMITS)
    for tier, limits in plans.PLAN_LIMITS.items():
        assert rows[tier] == [
            str(limits["max_workspaces"]),
            fmt(limits["max_resource_size_bytes"]),
            fmt(limits["max_total_storage_bytes"]),
            str(limits["max_active_runs"]),
            fmt(limits["max_run_memory_bytes"]),
            fmt(limits["max_export_bytes"]),
        ]
