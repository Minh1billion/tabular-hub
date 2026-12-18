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


def _is_email_shape(email: str) -> bool:
    """Deliberately loose shape check (no regex, so no backtracking).

    Args:
        email (str): Candidate address.
    Returns:
        bool: True when it looks like `name@domain.tld`.
    """
    if any(ch.isspace() for ch in email):
        return False
    local, sep, domain = email.partition("@")
    if not sep or not local or "@" in domain:
        return False
    return "." in domain[1:-1]


def normalize_email(email: str) -> str:
    """Normalize and validate an email address.

    Args:
        email (str): Raw address.
    Returns:
        str: Trimmed, lowercase address.
    Raises:
        AppError: Address does not look like `name@domain.tld`.
    """
    normalized = email.strip().lower()
    if not _is_email_shape(normalized):
        raise AppError("Invalid email address")
    return normalized


def _member_read(user: User, role: str, joined_at: datetime | None) -> MemberRead:
    """Build a member entry.

    Args:
        user (User): The person.
        role (str): Their role.
        joined_at (datetime | None): When they were added.
    Returns:
        MemberRead: Public member info.
    """
    return MemberRead(
        user_id=user.id,
        email=user.email,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        role=role,
        joined_at=joined_at,
    )

def _invitation_read(invitation: WorkspaceInvitation, now: datetime) -> InvitationRead:
    # Expiry is evaluated on read; the stored status only changes when the invitation is processed.
    """Build an invitation entry, reporting overdue pending invitations as expired.

    Args:
        invitation (WorkspaceInvitation): Stored invitation.
        now (datetime): Current time.
    Returns:
        InvitationRead: Invitation with an up-to-date status.
    """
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
    """Suggest users that can still be invited (excludes the owner and current members).

    Args:
        db (Session): DB session.
        workspace (Workspace): Target workspace.
        query (str): Text matched case-insensitively against email and display name; under 2 characters returns nothing.
        limit (int): Maximum suggestions.
    Returns:
        list[UserSearchItem]: Matches ordered by email.
    """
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
    """List everyone with access plus open invitations.

    Args:
        db (Session): DB session.
        workspace (Workspace): Target workspace.
    Returns:
        WorkspaceMembersRead: Owner, members and pending/expired invitations.
    """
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
        # The owner has no membership row, so the workspace creation time stands in for the join time.
        owner=_member_read(workspace.owner, ROLE_OWNER, workspace.created_at),
        members=[_member_read(member.user, member.role, member.created_at) for member in members],
        invitations=[_invitation_read(invitation, now) for invitation in invitations],
    )

def invite_member(
    db: Session, *, workspace: Workspace, inviter: User, email: str, role: str = ROLE_MEMBER
) -> InviteResult:
    """Give someone access: add existing users directly, otherwise create or refresh an invitation.

    Args:
        db (Session): DB session.
        workspace (Workspace): Target workspace.
        inviter (User): Owner sending the invite.
        email (str): Invitee's email.
        role (str): `member` or `viewer`.
    Returns:
        InviteResult: Added member or pending invitation, whether the email was sent, and the workspace link.
    Raises:
        AppError: Invalid role or email, or inviting the owner.
        ConflictError: The user is already a member.
    """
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
        # Existing users skip the invitation flow, so drop any older invitation for the same email.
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
    # Re-inviting refreshes the existing row (role, expiry): invitations are unique per workspace and email.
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
    """Change a member's role.

    Args:
        db (Session): DB session.
        workspace (Workspace): Target workspace.
        user_id (uuid.UUID): Member to change.
        role (str): `member` or `viewer`.
    Returns:
        MemberRead: Updated member.
    Raises:
        AppError: Invalid role.
        NotFoundError: Not a member.
    """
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
    """Remove a member's access (live connections are evicted separately by the caller).

    Args:
        db (Session): DB session.
        workspace (Workspace): Target workspace.
        user_id (uuid.UUID): Member to remove.
    Raises:
        NotFoundError: Not a member.
    """
    deleted = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == workspace.id, WorkspaceMember.user_id == user_id)
        .delete()
    )
    if deleted == 0:
        raise NotFoundError("Member not found")
    db.commit()

def revoke_invitation(db: Session, *, workspace: Workspace, invitation_id: uuid.UUID) -> None:
    """Delete an invitation.

    Args:
        db (Session): DB session.
        workspace (Workspace): Target workspace.
        invitation_id (uuid.UUID): Invitation to delete.
    Raises:
        NotFoundError: No such invitation in this workspace.
    """
    deleted = (
        db.query(WorkspaceInvitation)
        .filter(WorkspaceInvitation.workspace_id == workspace.id, WorkspaceInvitation.id == invitation_id)
        .delete()
    )
    if deleted == 0:
        raise NotFoundError("Invitation not found")
    db.commit()

def accept_pending_invitations(db: Session, *, user: User, email: str) -> list[uuid.UUID]:
    """Turn pending invitations for an email into memberships (called after a verified sign-in).

    Args:
        db (Session): DB session.
        user (User): User who just signed in.
        email (str): Verified email to match invitations against.
    Returns:
        list[uuid.UUID]: Workspaces the user was added to or already belongs to through an invitation.
    """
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

        # Owners need no membership row; an invitation to their own workspace is just marked accepted.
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
