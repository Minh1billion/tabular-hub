import pytest

from app.modules.billing import service as billing_service
from app.modules.billing.models import Subscription
from app.core.exceptions import WorkspaceLimitExceededError
from app.modules.workspace import service
from app.modules.workspace.models import Workspace

from factories import make_owner


@pytest.fixture()
def limit_two(monkeypatch):
    monkeypatch.setattr(
        billing_service,
        "effective_limits",
        lambda sub, now=None: {"max_workspaces": 2},
    )


@pytest.mark.test_id("WB-294")
def test_creates_workspace_under_limit(db, limit_two):
    owner = make_owner(db)
    created = service.create_workspace(db, owner_id=owner.id, name="a")
    assert created.name == "a"
    assert db.query(Workspace).filter_by(owner_id=owner.id).count() == 1


@pytest.mark.test_id("WB-295")
def test_rejects_at_limit_and_creates_nothing(db, limit_two):
    owner = make_owner(db)
    service.create_workspace(db, owner_id=owner.id, name="a")
    service.create_workspace(db, owner_id=owner.id, name="b")
    with pytest.raises(WorkspaceLimitExceededError):
        service.create_workspace(db, owner_id=owner.id, name="c")
    assert db.query(Workspace).filter_by(owner_id=owner.id).count() == 2


@pytest.mark.test_id("WB-296")
def test_subscription_is_locked_before_counting(db, limit_two, monkeypatch):
    owner = make_owner(db)
    order = []
    real_lock = billing_service.lock_subscription
    real_count = billing_service.count_owned_workspaces
    monkeypatch.setattr(billing_service, "lock_subscription", lambda d, u: (order.append("lock"), real_lock(d, u))[1])
    monkeypatch.setattr(billing_service, "count_owned_workspaces", lambda d, u: (order.append("count"), real_count(d, u))[1])
    service.create_workspace(db, owner_id=owner.id, name="a")
    assert order == ["lock", "count"]


@pytest.mark.test_id("WB-297")
def test_lock_creates_free_subscription_once(db):
    owner = make_owner(db)
    first = billing_service.lock_subscription(db, owner.id)
    db.commit()
    second = billing_service.lock_subscription(db, owner.id)
    assert first.id == second.id
    assert (first.tier, first.status) == ("free", "active")
    assert db.query(Subscription).filter_by(user_id=owner.id).count() == 1


@pytest.mark.test_id("WB-298")
def test_lost_insert_race_reuses_the_winning_row(db, monkeypatch):
    owner = make_owner(db)
    winner = Subscription(user_id=owner.id, tier="pro", status="active")
    db.add(winner)
    db.commit()

    real_select = billing_service._select_subscription_for_update
    calls = {"n": 0}

    def first_lookup_misses(d, u):
        calls["n"] += 1
        return None if calls["n"] == 1 else real_select(d, u)

    monkeypatch.setattr(billing_service, "_select_subscription_for_update", first_lookup_misses)
    sub = billing_service.lock_subscription(db, owner.id)
    assert sub.id == winner.id
    assert sub.tier == "pro"
    assert db.query(Subscription).filter_by(user_id=owner.id).count() == 1


@pytest.mark.test_id("WB-299")
def test_other_owners_workspaces_are_not_counted(db, limit_two):
    a, b = make_owner(db), make_owner(db)
    service.create_workspace(db, owner_id=a.id, name="a1")
    service.create_workspace(db, owner_id=a.id, name="a2")
    assert service.create_workspace(db, owner_id=b.id, name="b1").name == "b1"
