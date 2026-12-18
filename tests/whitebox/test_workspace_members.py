import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.core.config import settings
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.modules.auth.models import User
from app.modules.workspace import members
from app.modules.workspace.models import (
    INVITATION_ACCEPTED,
    INVITATION_EXPIRED,
    INVITATION_PENDING,
    ROLE_MEMBER,
    ROLE_OWNER,
    ROLE_VIEWER,
    Workspace,
    WorkspaceInvitation,
    WorkspaceMember,
)

from factories import make_workspace


def make_user(db, email=None, name=None):
    user = User(email=email or f"{uuid.uuid4().hex}@t.invalid", display_name=name)
    db.add(user)
    db.commit()
    return user


def make_invitation(db, workspace, inviter, email, status=INVITATION_PENDING, role=ROLE_MEMBER, expires_in_days=7):
    invitation = WorkspaceInvitation(
        workspace_id=workspace.id,
        email=email,
        role=role,
        status=status,
        invited_by=inviter.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=expires_in_days),
    )
    db.add(invitation)
    db.commit()
    return invitation


def add_member(db, workspace, user, role=ROLE_MEMBER):
    member = WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role)
    db.add(member)
    db.commit()
    return member


@pytest.fixture()
def owner(db):
    return make_user(db, email="owner@t.invalid", name="Olivia Owner")


@pytest.fixture()
def ws(db, owner):
    return make_workspace(db, owner=owner)


@pytest.fixture()
def sent_mail(monkeypatch):
    """Capture invitation emails; `result` controls what the mail service reports."""
    calls = []
    state = {"result": True}

    def fake_send(**kwargs):
        calls.append(kwargs)
        return state["result"]

    monkeypatch.setattr(members.mail_service, "send_workspace_invitation", fake_send)
    fake_send.calls = calls
    fake_send.state = state
    return fake_send


# --- normalize_email ------------------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-305")
def test_normalize_email_trims_and_lowercases():
    assert members.normalize_email("  Alice@Example.COM ") == "alice@example.com"


@pytest.mark.test_id("WB-306")
@pytest.mark.parametrize("bad", ["", "plain", "a@b", "a b@c.d", "@c.d", "a@.", "a@@b.c"])
def test_normalize_email_rejects_malformed_addresses(bad):
    with pytest.raises(AppError):
        members.normalize_email(bad)


# --- search_users ---------------------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-307")
def test_search_requires_at_least_two_characters(db, ws):
    make_user(db, email="zed@t.invalid")
    assert members.search_users(db, workspace=ws, query=" z ") == []
    assert members.search_users(db, workspace=ws, query="") == []


@pytest.mark.test_id("WB-308")
def test_search_matches_email_or_display_name_case_insensitively(db, ws):
    make_user(db, email="bob@t.invalid", name="Robert")
    make_user(db, email="carol@t.invalid", name="Bobby Tables")
    make_user(db, email="dave@t.invalid", name="Dave")
    found = members.search_users(db, workspace=ws, query="BOB")
    assert [item.email for item in found] == ["bob@t.invalid", "carol@t.invalid"]


@pytest.mark.test_id("WB-309")
def test_search_excludes_owner_and_existing_members(db, ws):
    member = make_user(db, email="member@t.invalid")
    add_member(db, ws, member)
    make_user(db, email="candidate@t.invalid")
    found = members.search_users(db, workspace=ws, query="@t.invalid")
    assert [item.email for item in found] == ["candidate@t.invalid"]


@pytest.mark.test_id("WB-310")
def test_search_respects_the_limit(db, ws):
    for index in range(5):
        make_user(db, email=f"user{index}@t.invalid")
    assert len(members.search_users(db, workspace=ws, query="user", limit=3)) == 3


# --- list_members ---------------------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-311")
def test_list_members_reports_owner_members_and_open_invitations(db, ws, owner):
    viewer = make_user(db, email="viewer@t.invalid")
    add_member(db, ws, viewer, ROLE_VIEWER)
    make_invitation(db, ws, owner, "pending@t.invalid")
    make_invitation(db, ws, owner, "late@t.invalid", expires_in_days=-1)
    make_invitation(db, ws, owner, "done@t.invalid", status=INVITATION_ACCEPTED)
    result = members.list_members(db, workspace=ws)
    assert (result.owner.email, result.owner.role) == ("owner@t.invalid", ROLE_OWNER)
    assert [(item.email, item.role) for item in result.members] == [("viewer@t.invalid", ROLE_VIEWER)]
    statuses = {item.email: item.status for item in result.invitations}
    assert statuses == {"pending@t.invalid": INVITATION_PENDING, "late@t.invalid": INVITATION_EXPIRED}


# --- invite_member --------------------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-312")
def test_invite_rejects_roles_that_cannot_be_assigned(db, ws, owner, sent_mail):
    with pytest.raises(AppError, match="role"):
        members.invite_member(db, workspace=ws, inviter=owner, email="x@t.invalid", role=ROLE_OWNER)
    assert sent_mail.calls == []


@pytest.mark.test_id("WB-313")
def test_invite_rejects_invalid_email(db, ws, owner, sent_mail):
    with pytest.raises(AppError, match="email"):
        members.invite_member(db, workspace=ws, inviter=owner, email="nope", role=ROLE_MEMBER)


@pytest.mark.test_id("WB-314")
def test_invite_rejects_the_inviters_own_email_in_any_case(db, ws, owner, sent_mail):
    with pytest.raises(AppError, match="already own"):
        members.invite_member(db, workspace=ws, inviter=owner, email=" OWNER@t.invalid ")


@pytest.mark.test_id("WB-315")
def test_invite_rejects_the_workspace_owner_when_invited_by_someone_else(db, ws, sent_mail):
    editor = make_user(db, email="editor@t.invalid")
    with pytest.raises(AppError, match="already own"):
        members.invite_member(db, workspace=ws, inviter=editor, email="owner@t.invalid")


@pytest.mark.test_id("WB-316")
def test_inviting_an_existing_user_adds_them_directly(db, ws, owner, sent_mail):
    guest = make_user(db, email="guest@t.invalid", name="Gwen")
    make_invitation(db, ws, owner, "guest@t.invalid")  # stale invitation from before they signed up
    result = members.invite_member(db, workspace=ws, inviter=owner, email="Guest@T.invalid", role=ROLE_VIEWER)
    assert result.invitation is None
    assert (result.member.user_id, result.member.role) == (guest.id, ROLE_VIEWER)
    stored = db.query(WorkspaceMember).filter_by(workspace_id=ws.id, user_id=guest.id).one()
    assert (stored.role, stored.invited_by) == (ROLE_VIEWER, owner.id)
    assert db.query(WorkspaceInvitation).filter_by(workspace_id=ws.id).count() == 0
    assert result.email_sent is True
    assert result.invite_url.endswith(str(ws.id))
    call = sent_mail.calls[0]
    assert call["to_email"] == "guest@t.invalid" and call["has_account"] is True
    assert call["inviter_name"] == "Olivia Owner" and call["workspace_name"] == ws.name


@pytest.mark.test_id("WB-317")
def test_inviting_an_existing_member_conflicts(db, ws, owner, sent_mail):
    guest = make_user(db, email="guest@t.invalid")
    add_member(db, ws, guest)
    with pytest.raises(ConflictError):
        members.invite_member(db, workspace=ws, inviter=owner, email="guest@t.invalid")
    assert sent_mail.calls == []


@pytest.mark.test_id("WB-318")
def test_inviting_an_unknown_email_creates_a_pending_invitation(db, ws, owner, sent_mail):
    before = datetime.now(timezone.utc)
    result = members.invite_member(db, workspace=ws, inviter=owner, email=" New@T.invalid ", role=ROLE_VIEWER)
    assert result.member is None
    invitation = db.query(WorkspaceInvitation).filter_by(workspace_id=ws.id).one()
    assert (invitation.email, invitation.role, invitation.status) == ("new@t.invalid", ROLE_VIEWER, INVITATION_PENDING)
    expires = invitation.expires_at.replace(tzinfo=timezone.utc)
    assert expires - before >= timedelta(days=settings.INVITATION_TTL_DAYS) - timedelta(seconds=5)
    assert result.invitation.status == INVITATION_PENDING
    assert sent_mail.calls[0]["has_account"] is False and sent_mail.calls[0]["to_email"] == "new@t.invalid"


@pytest.mark.test_id("WB-319")
@pytest.mark.parametrize("delivered", [True, False])
def test_invitation_reports_whether_the_email_went_out(db, ws, owner, sent_mail, delivered):
    sent_mail.state["result"] = delivered
    result = members.invite_member(db, workspace=ws, inviter=owner, email="new@t.invalid")
    assert result.email_sent is delivered
    assert result.invite_url  # always usable as a manual fallback


@pytest.mark.test_id("WB-320")
def test_reinviting_refreshes_the_existing_invitation(db, ws, owner, sent_mail):
    other = make_user(db, email="other@t.invalid")
    old = make_invitation(
        db, ws, owner, "new@t.invalid", status=INVITATION_EXPIRED, role=ROLE_VIEWER, expires_in_days=-3
    )
    old.accepted_at = datetime.now(timezone.utc)
    db.commit()
    result = members.invite_member(db, workspace=ws, inviter=other, email="new@t.invalid", role=ROLE_MEMBER)
    invitations = db.query(WorkspaceInvitation).filter_by(workspace_id=ws.id).all()
    assert len(invitations) == 1
    refreshed = invitations[0]
    assert (refreshed.status, refreshed.role, refreshed.invited_by) == (INVITATION_PENDING, ROLE_MEMBER, other.id)
    assert refreshed.accepted_at is None
    assert refreshed.expires_at.replace(tzinfo=timezone.utc) > datetime.now(timezone.utc)
    assert result.invitation.role == ROLE_MEMBER


# --- role changes / removal / revocation ----------------------------------------------------------------------------


@pytest.mark.test_id("WB-321")
def test_update_member_role(db, ws):
    guest = make_user(db, email="guest@t.invalid")
    add_member(db, ws, guest, ROLE_MEMBER)
    updated = members.update_member_role(db, workspace=ws, user_id=guest.id, role=ROLE_VIEWER)
    assert (updated.user_id, updated.role) == (guest.id, ROLE_VIEWER)
    assert db.query(WorkspaceMember).filter_by(user_id=guest.id).one().role == ROLE_VIEWER


@pytest.mark.test_id("WB-322")
def test_update_member_role_validates_role_and_membership(db, ws):
    guest = make_user(db)
    add_member(db, ws, guest)
    with pytest.raises(AppError):
        members.update_member_role(db, workspace=ws, user_id=guest.id, role=ROLE_OWNER)
    with pytest.raises(NotFoundError):
        members.update_member_role(db, workspace=ws, user_id=uuid.uuid4(), role=ROLE_VIEWER)


@pytest.mark.test_id("WB-323")
def test_remove_member(db, ws):
    guest = make_user(db)
    add_member(db, ws, guest)
    members.remove_member(db, workspace=ws, user_id=guest.id)
    assert db.query(WorkspaceMember).filter_by(workspace_id=ws.id).count() == 0
    with pytest.raises(NotFoundError):
        members.remove_member(db, workspace=ws, user_id=guest.id)


@pytest.mark.test_id("WB-324")
def test_remove_member_is_scoped_to_the_workspace(db, ws, owner):
    other_ws = make_workspace(db, owner=owner)
    guest = make_user(db)
    add_member(db, other_ws, guest)
    with pytest.raises(NotFoundError):
        members.remove_member(db, workspace=ws, user_id=guest.id)
    assert db.query(WorkspaceMember).filter_by(workspace_id=other_ws.id).count() == 1


@pytest.mark.test_id("WB-325")
def test_revoke_invitation_is_scoped_to_the_workspace(db, ws, owner):
    other_ws = make_workspace(db, owner=owner)
    invitation = make_invitation(db, other_ws, owner, "x@t.invalid")
    with pytest.raises(NotFoundError):
        members.revoke_invitation(db, workspace=ws, invitation_id=invitation.id)
    members.revoke_invitation(db, workspace=other_ws, invitation_id=invitation.id)
    assert db.query(WorkspaceInvitation).count() == 0


# --- accept_pending_invitations -------------------------------------------------------------------------------------


@pytest.mark.test_id("WB-326")
def test_accept_without_invitations_returns_nothing(db, owner):
    user = make_user(db)
    assert members.accept_pending_invitations(db, user=user, email=user.email) == []


@pytest.mark.test_id("WB-327")
def test_accept_turns_pending_invitations_into_memberships(db, ws, owner):
    second_ws = make_workspace(db, owner=owner)
    user = make_user(db, email="new@t.invalid")
    make_invitation(db, ws, owner, "new@t.invalid", role=ROLE_VIEWER)
    make_invitation(db, second_ws, owner, "new@t.invalid", role=ROLE_MEMBER)
    joined = members.accept_pending_invitations(db, user=user, email=" New@T.invalid ")
    assert set(joined) == {ws.id, second_ws.id}
    roles = {m.workspace_id: (m.role, m.invited_by) for m in db.query(WorkspaceMember).filter_by(user_id=user.id)}
    assert roles == {ws.id: (ROLE_VIEWER, owner.id), second_ws.id: (ROLE_MEMBER, owner.id)}
    invitations = db.query(WorkspaceInvitation).all()
    assert all(i.status == INVITATION_ACCEPTED and i.accepted_at is not None for i in invitations)


@pytest.mark.test_id("WB-328")
def test_accept_marks_overdue_invitations_expired_without_joining(db, ws, owner):
    user = make_user(db, email="late@t.invalid")
    invitation = make_invitation(db, ws, owner, "late@t.invalid", expires_in_days=-1)
    assert members.accept_pending_invitations(db, user=user, email="late@t.invalid") == []
    db.refresh(invitation)
    assert invitation.status == INVITATION_EXPIRED
    assert db.query(WorkspaceMember).count() == 0


@pytest.mark.test_id("WB-329")
def test_accept_expires_invitations_to_deleted_workspaces(db, ws, owner):
    user = make_user(db, email="new@t.invalid")
    invitation = make_invitation(db, ws, owner, "new@t.invalid")
    ws.deleted_at = datetime.now(timezone.utc)
    db.commit()
    assert members.accept_pending_invitations(db, user=user, email="new@t.invalid") == []
    db.refresh(invitation)
    assert invitation.status == INVITATION_EXPIRED


@pytest.mark.test_id("WB-330")
def test_accept_for_the_owner_marks_accepted_without_a_membership(db, ws, owner):
    invitation = make_invitation(db, ws, owner, "owner@t.invalid")
    assert members.accept_pending_invitations(db, user=owner, email="owner@t.invalid") == []
    db.refresh(invitation)
    assert invitation.status == INVITATION_ACCEPTED
    assert db.query(WorkspaceMember).count() == 0


@pytest.mark.test_id("WB-331")
def test_accept_does_not_duplicate_an_existing_membership(db, ws, owner):
    user = make_user(db, email="new@t.invalid")
    add_member(db, ws, user, ROLE_VIEWER)
    make_invitation(db, ws, owner, "new@t.invalid", role=ROLE_MEMBER)
    assert members.accept_pending_invitations(db, user=user, email="new@t.invalid") == [ws.id]
    memberships = db.query(WorkspaceMember).filter_by(user_id=user.id).all()
    assert [(m.role) for m in memberships] == [ROLE_VIEWER]


@pytest.mark.test_id("WB-332")
def test_accept_ignores_invitations_for_other_emails(db, ws, owner):
    user = make_user(db, email="me@t.invalid")
    make_invitation(db, ws, owner, "someone-else@t.invalid")
    assert members.accept_pending_invitations(db, user=user, email="me@t.invalid") == []
    assert db.query(Workspace).count() == 1 and db.query(WorkspaceMember).count() == 0
