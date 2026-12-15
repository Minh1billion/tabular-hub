import re
import uuid
from datetime import datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.modules.auth.models import User
from app.modules.mail import service as mail_service
from app.modules.workspace.models import (
    ASSIGNABLE_ROLES,
    INVITATION_ACCEPTED,
    INVITATION_EXPIRED,
    INVITATION_PENDING,
    ROLE_MEMBER,
    ROLE_OWNER,
    Workspace,
    WorkspaceInvitation,
    WorkspaceMember,
)
from app.modules.workspace.schemas import (
    InvitationRead,
    InviteResult,
    MemberRead,
    UserSearchItem,
    WorkspaceMembersRead,
)
from app.modules.workspace.utils import aware, utcnow

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_email(email: str) -> str:
    normalized = email.strip().lower()
    if not EMAIL_PATTERN.match(normalized):
        raise AppError("Invalid email address")
    return normalized


def _member_read(user: User, role: str, joined_at: datetime | None) -> MemberRead:
    return MemberRead(
        user_id=user.id,
        email=user.email,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        role=role,
        joined_at=joined_at,
    )

def _invitation_read(invitation: WorkspaceInvitation, now: datetime) -> InvitationRead:
    expired = invitation.status == INVITATION_PENDING and aware(invitation.expires_at) <= now
    return InvitationRead(
        id=invitation.id,
        email=invitation.email,
        role=invitation.role or ROLE_MEMBER,
        status=INVITATION_EXPIRED if expired else invitation.status,
        expires_at=invitation.expires_at,
        created_at=invitation.created_at,
    )

def search_users(db: Session, *, workspace: Workspace, query: str, limit: int = 6) -> list[UserSearchItem]:
    term = query.strip().lower()
    if len(term) < 2:
        return []
    pattern = f"%{term}%"
    existing_member_ids = select(WorkspaceMember.user_id).where(WorkspaceMember.workspace_id == workspace.id)
    users = (
        db.query(User)
        .filter(
            User.id != workspace.owner_id,
            ~User.id.in_(existing_member_ids),
            or_(
                func.lower(User.email).like(pattern),
                func.lower(func.coalesce(User.display_name, "")).like(pattern),
            ),
        )
        .order_by(func.lower(User.email))
        .limit(limit)
        .all()
    )
    return [UserSearchItem.model_validate(user) for user in users]

def list_members(db: Session, *, workspace: Workspace) -> WorkspaceMembersRead:
    members = (
        db.query(WorkspaceMember)
        .options(joinedload(WorkspaceMember.user))
        .filter(WorkspaceMember.workspace_id == workspace.id)
        .order_by(WorkspaceMember.created_at)
        .all()
    )
    invitations = (
        db.query(WorkspaceInvitation)
        .filter(
            WorkspaceInvitation.workspace_id == workspace.id,
            WorkspaceInvitation.status.in_([INVITATION_PENDING, INVITATION_EXPIRED]),
        )
        .order_by(WorkspaceInvitation.created_at)
        .all()
    )
    now = utcnow()
    return WorkspaceMembersRead(
        owner=_member_read(workspace.owner, ROLE_OWNER, workspace.created_at),
        members=[_member_read(member.user, member.role, member.created_at) for member in members],
        invitations=[_invitation_read(invitation, now) for invitation in invitations],
    )

def invite_member(
    db: Session, *, workspace: Workspace, inviter: User, email: str, role: str = ROLE_MEMBER
) -> InviteResult:
    if role not in ASSIGNABLE_ROLES:
        raise AppError("Invalid workspace role")
    normalized = normalize_email(email)
    if normalized == inviter.email.strip().lower():
        raise AppError("You already own this workspace")

    inviter_name = inviter.display_name or inviter.email
    invite_url = mail_service.build_workspace_url(workspace.id)

    existing_user = db.query(User).filter(func.lower(User.email) == normalized).first()
    if existing_user:
        if existing_user.id == workspace.owner_id:
            raise AppError("You already own this workspace")
        already_member = (
            db.query(WorkspaceMember.id)
            .filter(WorkspaceMember.workspace_id == workspace.id, WorkspaceMember.user_id == existing_user.id)
            .first()
        )
        if already_member:
            raise ConflictError("This user is already a member of the workspace")

        member = WorkspaceMember(
            workspace_id=workspace.id,
            user_id=existing_user.id,
            role=role,
            invited_by=inviter.id,
        )
        db.add(member)
        db.query(WorkspaceInvitation).filter(
            WorkspaceInvitation.workspace_id == workspace.id,
            WorkspaceInvitation.email == normalized,
        ).delete()
        db.commit()
        db.refresh(member)

        email_sent = mail_service.send_workspace_invitation(
            to_email=existing_user.email,
            inviter_name=inviter_name,
            workspace_name=workspace.name,
            workspace_id=workspace.id,
            has_account=True,
        )
        return InviteResult(
            member=_member_read(existing_user, member.role, member.created_at),
            email_sent=email_sent,
            invite_url=invite_url,
        )

    now = utcnow()
    expires_at = now + timedelta(days=settings.INVITATION_TTL_DAYS)
    invitation = (
        db.query(WorkspaceInvitation)
        .filter(WorkspaceInvitation.workspace_id == workspace.id, WorkspaceInvitation.email == normalized)
        .first()
    )
    if invitation:
        invitation.role = role
        invitation.status = INVITATION_PENDING
        invitation.invited_by = inviter.id
        invitation.expires_at = expires_at
        invitation.accepted_at = None
    else:
        invitation = WorkspaceInvitation(
            workspace_id=workspace.id,
            email=normalized,
            role=role,
            status=INVITATION_PENDING,
            invited_by=inviter.id,
            expires_at=expires_at,
        )
        db.add(invitation)
    db.commit()
    db.refresh(invitation)

    email_sent = mail_service.send_workspace_invitation(
        to_email=normalized,
        inviter_name=inviter_name,
        workspace_name=workspace.name,
        workspace_id=workspace.id,
        has_account=False,
    )
    return InviteResult(invitation=_invitation_read(invitation, now), email_sent=email_sent, invite_url=invite_url)

def update_member_role(db: Session, *, workspace: Workspace, user_id: uuid.UUID, role: str) -> MemberRead:
    if role not in ASSIGNABLE_ROLES:
        raise AppError("Invalid workspace role")
    member = (
        db.query(WorkspaceMember)
        .options(joinedload(WorkspaceMember.user))
        .filter(WorkspaceMember.workspace_id == workspace.id, WorkspaceMember.user_id == user_id)
        .first()
    )
    if member is None:
        raise NotFoundError("Member not found")
    member.role = role
    db.commit()
    db.refresh(member)
    return _member_read(member.user, member.role, member.created_at)

def remove_member(db: Session, *, workspace: Workspace, user_id: uuid.UUID) -> None:
    deleted = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == workspace.id, WorkspaceMember.user_id == user_id)
        .delete()
    )
    if deleted == 0:
        raise NotFoundError("Member not found")
    db.commit()

def revoke_invitation(db: Session, *, workspace: Workspace, invitation_id: uuid.UUID) -> None:
    deleted = (
        db.query(WorkspaceInvitation)
        .filter(WorkspaceInvitation.workspace_id == workspace.id, WorkspaceInvitation.id == invitation_id)
        .delete()
    )
    if deleted == 0:
        raise NotFoundError("Invitation not found")
    db.commit()

def accept_pending_invitations(db: Session, *, user: User, email: str) -> list[uuid.UUID]:
    invitations = (
        db.query(WorkspaceInvitation)
        .filter(
            WorkspaceInvitation.email == email.strip().lower(),
            WorkspaceInvitation.status == INVITATION_PENDING,
        )
        .all()
    )
    if not invitations:
        return []

    now = utcnow()
    joined: list[uuid.UUID] = []
    for invitation in invitations:
        if aware(invitation.expires_at) <= now:
            invitation.status = INVITATION_EXPIRED
            continue

        workspace = (
            db.query(Workspace)
            .filter(Workspace.id == invitation.workspace_id, Workspace.deleted_at.is_(None))
            .first()
        )
        if workspace is None:
            invitation.status = INVITATION_EXPIRED
            continue

        if workspace.owner_id != user.id:
            already_member = (
                db.query(WorkspaceMember.id)
                .filter(WorkspaceMember.workspace_id == workspace.id, WorkspaceMember.user_id == user.id)
                .first()
            )
            if not already_member:
                db.add(
                    WorkspaceMember(
                        workspace_id=workspace.id,
                        user_id=user.id,
                        role=invitation.role or ROLE_MEMBER,
                        invited_by=invitation.invited_by,
                    )
                )
            joined.append(workspace.id)

        invitation.status = INVITATION_ACCEPTED
        invitation.accepted_at = now

    db.commit()
    return joined
