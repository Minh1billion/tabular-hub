"""Role-based access to a workspace: owner, member, viewer, stranger."""

from datetime import datetime, timezone

import pytest

from app.api import dependencies as deps
from app.core.exceptions import ForbiddenError, NotFoundError
from app.modules.workspace import service
from app.modules.workspace.models import ROLE_MEMBER, ROLE_OWNER, ROLE_VIEWER, WorkspaceMember

from factories import make_owner, make_workspace


def _add_member(db, workspace, role):
    user = make_owner(db)
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role))
    db.commit()
    return user


def _access(db, workspace, user):
    return deps.resolve_workspace_access(db, workspace.id, user.id)


@pytest.fixture()
def owner(db):
    return make_owner(db)


@pytest.fixture()
def ws(db, owner):
    return make_workspace(db, owner)


@pytest.mark.test_id("WB-281")
def test_owner_gets_the_owner_role(db, ws, owner):
    access = _access(db, ws, owner)
    assert (access.role, access.is_owner, access.can_edit) == (ROLE_OWNER, True, True)


@pytest.mark.test_id("WB-282")
def test_member_can_edit_but_is_not_the_owner(db, ws):
    access = _access(db, ws, _add_member(db, ws, ROLE_MEMBER))
    assert (access.role, access.is_owner, access.can_edit) == (ROLE_MEMBER, False, True)


@pytest.mark.test_id("WB-283")
def test_viewer_can_neither_edit_nor_own(db, ws):
    access = _access(db, ws, _add_member(db, ws, ROLE_VIEWER))
    assert (access.role, access.is_owner, access.can_edit) == (ROLE_VIEWER, False, False)


@pytest.mark.test_id("WB-284")
def test_stranger_is_forbidden(db, ws):
    with pytest.raises(ForbiddenError):
        _access(db, ws, make_owner(db))


@pytest.mark.test_id("WB-285")
def test_deleted_workspace_is_not_found_even_for_the_owner(db, ws, owner):
    ws.deleted_at = datetime.now(timezone.utc)
    db.commit()
    with pytest.raises(NotFoundError):
        _access(db, ws, owner)


@pytest.mark.test_id("WB-286")
def test_owner_only_actions_are_refused_to_a_member(db, ws):
    access = _access(db, ws, _add_member(db, ws, ROLE_MEMBER))
    with pytest.raises(ForbiddenError, match="Only the workspace owner"):
        deps.get_owner_workspace(access)


@pytest.mark.test_id("WB-287")
def test_owner_only_actions_are_refused_to_a_viewer(db, ws):
    access = _access(db, ws, _add_member(db, ws, ROLE_VIEWER))
    with pytest.raises(ForbiddenError, match="Only the workspace owner"):
        deps.get_owner_workspace(access)


@pytest.mark.test_id("WB-288")
def test_owner_only_actions_are_allowed_to_the_owner(db, ws, owner):
    assert deps.get_owner_workspace(_access(db, ws, owner)) is ws


@pytest.mark.test_id("WB-289")
def test_editing_is_refused_to_a_viewer(db, ws):
    access = _access(db, ws, _add_member(db, ws, ROLE_VIEWER))
    with pytest.raises(ForbiddenError, match="view-only"):
        deps.get_editable_workspace(access)


@pytest.mark.test_id("WB-290")
@pytest.mark.parametrize("role", [ROLE_OWNER, ROLE_MEMBER, ROLE_VIEWER])
def test_every_role_can_read_the_workspace(db, ws, owner, role):
    user = owner if role == ROLE_OWNER else _add_member(db, ws, role)
    assert deps.get_accessible_workspace(_access(db, ws, user)) is ws


@pytest.mark.test_id("WB-291")
def test_workspace_list_shows_shared_workspaces_with_the_callers_role(db, ws):
    viewer = _add_member(db, ws, ROLE_VIEWER)
    own = make_workspace(db, viewer)

    roles = {item.id: item.role for item in service.list_workspaces(db, user_id=viewer.id)}

    assert roles == {ws.id: ROLE_VIEWER, own.id: ROLE_OWNER}


@pytest.mark.test_id("WB-292")
def test_workspace_list_hides_workspaces_the_user_has_no_access_to(db, ws):
    stranger = make_owner(db)
    assert service.list_workspaces(db, user_id=stranger.id) == []


@pytest.mark.test_id("WB-293")
def test_workspace_list_hides_deleted_shared_workspaces(db, ws):
    member = _add_member(db, ws, ROLE_MEMBER)
    ws.deleted_at = datetime.now(timezone.utc)
    db.commit()
    assert service.list_workspaces(db, user_id=member.id) == []
