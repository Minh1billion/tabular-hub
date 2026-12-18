"""Deleting a workspace removes its datasets, custom nodes, memberships and hides it everywhere."""

from types import SimpleNamespace

import pytest

from app.core.exceptions import AppError
from app.modules.resources.models import ResourceUsage
from app.modules.workspace import service
from app.modules.workspace.models import ROLE_MEMBER, WorkspaceMember

from factories import make_owner, make_workspace


class FakeEngine:
    """Records the engine calls delete_workspace makes; every call yields one final event."""

    def __init__(self, keys=("a.csv", "b.csv"), custom=("my_node",), fail_on=None):
        self.deleted_resources, self.unregistered, self.buckets = [], [], set()
        self.fail_on = fail_on
        outer = self

        def done(data):
            yield {"event": "completed", "data": data}

        def failed():
            yield {"event": "failed", "error": "boom"}

        def pick(name, data):
            return failed() if outer.fail_on == name else done(data)

        def list_resources(bucket):
            outer.buckets.add(bucket)
            return pick("list_resources", {"keys": list(keys)})

        def delete_resource(key, bucket):
            outer.deleted_resources.append(key)
            return pick("delete_resource", {})

        def list_nodes(bucket):
            return pick("list_nodes", {"custom": [{"name": n} for n in custom]})

        def unregister_node(name, bucket):
            outer.unregistered.append(name)
            return pick("unregister_node", {})

        self.data_resource = SimpleNamespace(list=list_resources, delete=delete_resource)
        self.node_library = SimpleNamespace(list_nodes=list_nodes, unregister_node=unregister_node)


@pytest.mark.test_id("WB-300")
def test_every_dataset_and_custom_node_of_the_workspace_is_removed(db, workspace):
    engine = FakeEngine()

    service.delete_workspace(db, workspace=workspace, engine=engine)

    assert engine.buckets == {str(workspace.id)}
    assert engine.deleted_resources == ["a.csv", "b.csv"]
    assert engine.unregistered == ["my_node"]


@pytest.mark.test_id("WB-301")
def test_workspace_disappears_from_the_owners_list(db, workspace):
    service.delete_workspace(db, workspace=workspace, engine=FakeEngine())

    assert service.list_workspaces(db, user_id=workspace.owner_id) == []
    assert workspace.deleted_at is not None


@pytest.mark.test_id("WB-302")
def test_memberships_and_usage_rows_are_removed(db, workspace):
    member = make_owner(db)
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=member.id, role=ROLE_MEMBER))
    db.add(ResourceUsage(workspace_id=workspace.id, key="a.csv", size_bytes=10))
    db.commit()

    service.delete_workspace(db, workspace=workspace, engine=FakeEngine())

    assert db.query(WorkspaceMember).filter_by(workspace_id=workspace.id).count() == 0
    assert db.query(ResourceUsage).filter_by(workspace_id=workspace.id).count() == 0
    assert service.list_workspaces(db, user_id=member.id) == []


@pytest.mark.test_id("WB-303")
def test_another_workspace_of_the_same_owner_is_untouched(db):
    owner = make_owner(db)
    doomed, kept = make_workspace(db, owner), make_workspace(db, owner)

    service.delete_workspace(db, workspace=doomed, engine=FakeEngine())

    assert [item.id for item in service.list_workspaces(db, user_id=owner.id)] == [kept.id]


@pytest.mark.test_id("WB-304")
@pytest.mark.parametrize("step", ["list_resources", "delete_resource", "list_nodes", "unregister_node"])
def test_engine_failure_aborts_without_soft_deleting(db, workspace, step):
    with pytest.raises(AppError):
        service.delete_workspace(db, workspace=workspace, engine=FakeEngine(fail_on=step))

    db.refresh(workspace)
    assert workspace.deleted_at is None
