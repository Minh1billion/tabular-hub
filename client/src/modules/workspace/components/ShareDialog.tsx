import { FormEvent, KeyboardEvent, ReactNode, useRef, useState } from 'react'
import { Avatar } from '@/shared/components/ui/Avatar'
import { Badge } from '@/shared/components/ui/Badge'
import { Button } from '@/shared/components/ui/Button'
import { IconButton } from '@/shared/components/ui/IconButton'
import { Input } from '@/shared/components/ui/Input'
import { Modal } from '@/shared/components/ui/Modal'
import { Select } from '@/shared/components/ui/Select'
import { TrashIcon } from '@/shared/components/ui/icons'
import { useClickOutside } from '@/shared/hooks/useClickOutside'
import { useDebounce } from '@/shared/hooks/useDebounce'
import { TranslateFn, useLocale } from '@/shared/hooks/useLocale'
import { tr } from '@/shared/lib/i18n'
import {
  useInviteMember,
  useRemoveMember,
  useRevokeInvitation,
  useSearchUsers,
  useUpdateMemberRole,
  useWorkspaceMembers,
} from '../hooks'
import { formatRelative } from '../lib/activity'
import {
  AssignableWorkspaceRole,
  InviteResult,
  UserSearchItem,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
} from '../types'

interface ShareDialogProps {
  workspace: Pick<Workspace, 'id' | 'name'>
  onClose: () => void
}

interface PendingInviteTarget {
  email: string
  user: UserSearchItem | null
}

// Deliberately loose shape check, written without a regex to avoid backtracking.
function isEmailShape(value: string): boolean {
  if (/\s/.test(value)) return false
  const parts = value.split('@')
  if (parts.length !== 2 || !parts[0]) return false
  return parts[1].slice(1, -1).includes('.')
}

function roleLabel(role: AssignableWorkspaceRole, t: TranslateFn): string {
  return role === 'viewer' ? t('Chỉ xem', 'Can view') : t('Chỉnh sửa', 'Can edit')
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : tr('Đã xảy ra lỗi. Vui lòng thử lại.', 'Something went wrong. Please try again.')
}

function PersonRow({
  member,
  roleControl,
  action,
}: {
  member: WorkspaceMember
  roleControl?: ReactNode
  action?: ReactNode
}) {
  const { t } = useLocale()
  const label = member.display_name || member.email
  return (
    <li className="sh-row">
      <Avatar name={label} imageUrl={member.avatar_url} size={30} />
      <div className="sh-who">
        <b>{label}</b>
        {member.display_name && <small>{member.email}</small>}
      </div>
      {roleControl ?? <Badge tone="team">{t('Chủ sở hữu', 'Owner')}</Badge>}
      {action}
    </li>
  )
}

function InvitationRow({ invitation, action }: { invitation: WorkspaceInvitation; action: ReactNode }) {
  const { t } = useLocale()
  const expired = invitation.status === 'expired'
  return (
    <li className="sh-row">
      <Avatar name={invitation.email} size={30} />
      <div className="sh-who">
        <b>{invitation.email}</b>
        <small>{expired ? t('Lời mời đã hết hạn', 'Invitation expired') : t(`Hết hạn ${formatRelative(invitation.expires_at)}`, `Expires ${formatRelative(invitation.expires_at)}`)}</small>
      </div>
      <Badge tone="personal">{roleLabel(invitation.role ?? 'member', t)}</Badge>
      <Badge tone={expired ? 'error' : 'pending'}>{expired ? t('Hết hạn', 'Expired') : t('Đang chờ', 'Pending')}</Badge>
      {action}
    </li>
  )
}

export function ShareDialog({ workspace, onClose }: ShareDialogProps) {
  const { t } = useLocale()
  const roleOptions: { value: AssignableWorkspaceRole; label: string }[] = [
    { value: 'member', label: roleLabel('member', t) },
    { value: 'viewer', label: roleLabel('viewer', t) },
  ]
  const { data, isLoading, isError, error, refetch } = useWorkspaceMembers(workspace.id)
  const invite = useInviteMember(workspace.id)
  const updateRole = useUpdateMemberRole(workspace.id)
  const remove = useRemoveMember(workspace.id)
  const revoke = useRevokeInvitation(workspace.id)

  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AssignableWorkspaceRole>('member')
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [confirmTarget, setConfirmTarget] = useState<PendingInviteTarget | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [result, setResult] = useState<{ email: string; role: AssignableWorkspaceRole; value: InviteResult } | null>(null)
  const [copied, setCopied] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const inputWrapRef = useRef<HTMLDivElement>(null)
  useClickOutside(inputWrapRef, () => setSuggestOpen(false), suggestOpen)

  const debouncedQuery = useDebounce(email, 200)
  const { data: suggestions = [] } = useSearchUsers(workspace.id, debouncedQuery)
  const showSuggestions = suggestOpen && !confirmTarget && suggestions.length > 0

  function selectSuggestion(user: UserSearchItem) {
    setEmail(user.email)
    setSuggestOpen(false)
    setFormError(null)
    setResult(null)
    setConfirmTarget({ email: user.email, user })
  }

  function handlePrepareInvite(event: FormEvent) {
    event.preventDefault()
    if (confirmTarget) {
      handleConfirmInvite()
      return
    }
    const value = email.trim()
    if (!value || invite.isPending) return
    if (!isEmailShape(value)) {
      setFormError(t('Vui lòng nhập địa chỉ email hợp lệ.', 'Enter a valid email address.'))
      return
    }
    const normalized = value.toLowerCase()
    const exactMatch = suggestions.find((u) => u.email.toLowerCase() === normalized) ?? null
    setFormError(null)
    setResult(null)
    setSuggestOpen(false)
    setConfirmTarget({ email: normalized, user: exactMatch })
  }

  function handleConfirmInvite() {
    if (!confirmTarget || invite.isPending) return
    setFormError(null)
    setResult(null)
    setCopied(false)
    const targetEmail = confirmTarget.email
    const targetRole = role
    invite.mutate(
      { email: targetEmail, role: targetRole },
      {
        onSuccess: (response) => {
          setResult({ email: targetEmail, role: targetRole, value: response })
          setEmail('')
          setConfirmTarget(null)
        },
        onError: (e) => {
          setFormError(messageOf(e))
          setConfirmTarget(null)
        },
      },
    )
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!showSuggestions) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((idx) => (idx + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((idx) => (idx - 1 + suggestions.length) % suggestions.length)
    } else if (event.key === 'Enter' && suggestions[activeIndex]) {
      event.preventDefault()
      selectSuggestion(suggestions[activeIndex])
    } else if (event.key === 'Escape') {
      setSuggestOpen(false)
    }
  }

  function handleRoleChange(userId: string, nextRole: AssignableWorkspaceRole) {
    setActionError(null)
    updateRole.mutate({ userId, role: nextRole }, { onError: (e) => setActionError(messageOf(e)) })
  }

  function handleRemove(userId: string) {
    setActionError(null)
    remove.mutate(userId, { onError: (e) => setActionError(messageOf(e)) })
  }

  function handleRevoke(invitationId: string) {
    setActionError(null)
    revoke.mutate(invitationId, { onError: (e) => setActionError(messageOf(e)) })
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Modal title={t(`Chia sẻ "${workspace.name}"`, `Share "${workspace.name}"`)} onClose={onClose} className="sh-modal">
      <form onSubmit={handlePrepareInvite}>
        <div className="field">
          <label className="field-label" htmlFor="share-email">
            {t('Mời qua email', 'Invite by email')}
          </label>
          <div className="sh-invite">
            <div ref={inputWrapRef} className="sh-input-wrap">
              <Input
                id="share-email"
                type="email"
                autoFocus
                autoComplete="off"
                value={email}
                onFocus={() => setSuggestOpen(true)}
                onKeyDown={handleInputKeyDown}
                onChange={(e) => {
                  setEmail(e.target.value)
                  setConfirmTarget(null)
                  setFormError(null)
                  setActiveIndex(0)
                  setSuggestOpen(true)
                }}
                placeholder="teammate@company.com"
                maxLength={254}
              />
              {showSuggestions && (
                <ul className="sh-suggest" role="listbox" aria-label={t('Người dùng gợi ý', 'Suggested users')}>
                  {suggestions.map((user, index) => {
                    const label = user.display_name || user.email
                    return (
                      <li key={user.id} role="option" aria-selected={index === activeIndex}>
                        <button
                          type="button"
                          className={index === activeIndex ? 'sh-suggest-item active' : 'sh-suggest-item'}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => selectSuggestion(user)}
                        >
                          <Avatar name={label} imageUrl={user.avatar_url} size={28} />
                          <span className="sh-who">
                            <b>{label}</b>
                            {user.display_name && <small>{user.email}</small>}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            <div className="sh-role">
              <Select
                ariaLabel={t('Mức quyền truy cập', 'Permission level')}
                value={role}
                options={roleOptions}
                onChange={(value) => setRole(value as AssignableWorkspaceRole)}
              />
            </div>
            {!confirmTarget && (
              <Button type="submit" size="sm" disabled={!email.trim() || invite.isPending}>
                {t('Mời', 'Invite')}
              </Button>
            )}
          </div>
          <span className="hint">
            {t(
              'Người chỉnh sửa có thể sửa pipeline, dataset và chạy luồng. Người chỉ xem chỉ có quyền đọc. Chỉ bạn mới được đổi tên, xóa hoặc chia sẻ.',
              'Editors can modify pipelines, datasets, and runs. Viewers have read-only access. Only you can rename, delete, or share.',
            )}
          </span>
        </div>

        {confirmTarget && (
          <div className="sh-confirm">
            <div className="sh-confirm-head">{t('Xác nhận lời mời', 'Confirm invitation')}</div>
            <div className="sh-confirm-user">
              <Avatar
                name={confirmTarget.user?.display_name || confirmTarget.email}
                imageUrl={confirmTarget.user?.avatar_url}
                size={34}
              />
              <div className="sh-who">
                <b>{confirmTarget.user?.display_name || confirmTarget.email}</b>
                <small>
                  {confirmTarget.user
                    ? t(`${confirmTarget.user.email} · Tài khoản đã có (cấp quyền ngay)`, `${confirmTarget.user.email} · Existing account (immediate access)`)
                    : t('Chưa có tài khoản · Sẽ nhận quyền ngay khi đăng nhập', 'No account yet · Will get access on sign-in')}
                </small>
              </div>
              <Badge tone="team">{roleLabel(role, t)}</Badge>
            </div>
            <div className="sh-confirm-actions">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={invite.isPending}
                onClick={() => setConfirmTarget(null)}
              >
                {t('Hủy', 'Cancel')}
              </Button>
              <Button type="button" size="sm" loading={invite.isPending} onClick={handleConfirmInvite}>
                {t('Xác nhận & Mời', 'Confirm & Invite')}
              </Button>
            </div>
          </div>
        )}

        {formError && <p className="err m-0 mb-3">{formError}</p>}
        {result && (
          <div className="sh-note">
            <p>
              {result.value.member
                ? t(
                    `${result.email} đã được cấp quyền "${roleLabel(result.role, t)}" vào Workspace này.`,
                    `${result.email} now has "${roleLabel(result.role, t)}" access to this workspace.`,
                  )
                : t(
                    `Đã tạo lời mời cho ${result.email} (${roleLabel(result.role, t)}). Người này sẽ có quyền truy cập khi đăng nhập bằng email này.`,
                    `Invitation created for ${result.email} (${roleLabel(result.role, t)}). They get access when they sign in with this email.`,
                  )}
            </p>
            {!result.value.email_sent && (
              <p className="sh-warn">
                {t('Không thể gửi email tự động.', 'The email could not be sent.')}{' '}
                <button type="button" className="sh-link" onClick={() => copyLink(result.value.invite_url)}>
                  {copied ? t('Đã sao chép liên kết', 'Link copied') : t('Sao chép liên kết', 'Copy the link')}
                </button>{' '}
                {t('và gửi trực tiếp cho họ.', 'and send it yourself.')}
              </p>
            )}
          </div>
        )}
      </form>

      <div className="sh-section">
        <h3>{t('Những người có quyền truy cập', 'People with access')}</h3>
        {isLoading && <div className="skeleton" style={{ height: 96 }} />}
        {isError && (
          <p className="err m-0">
            {messageOf(error)}{' '}
            <button type="button" className="sh-link" onClick={() => refetch()}>
              {t('Thử lại', 'Try again')}
            </button>
          </p>
        )}
        {data && (
          <ul className="sh-list">
            <PersonRow member={data.owner} />
            {data.members.map((member) => {
              const memberRole: AssignableWorkspaceRole = member.role === 'viewer' ? 'viewer' : 'member'
              const updating = updateRole.isPending && updateRole.variables?.userId === member.user_id
              return (
                <PersonRow
                  key={member.user_id}
                  member={member}
                  roleControl={
                    <div className="sh-role sh-role-inline">
                      <Select
                        className="sel-sm"
                        ariaLabel={t(`Quyền truy cập của ${member.display_name || member.email}`, `Permission for ${member.display_name || member.email}`)}
                        value={memberRole}
                        disabled={updating}
                        options={roleOptions}
                        onChange={(value) => handleRoleChange(member.user_id, value as AssignableWorkspaceRole)}
                      />
                    </div>
                  }
                  action={
                    <IconButton
                      size="sm"
                      flat
                      tone="danger"
                      tip={t('Gỡ quyền truy cập', 'Remove access')}
                      disabled={remove.isPending && remove.variables === member.user_id}
                      onClick={() => handleRemove(member.user_id)}
                    >
                      <TrashIcon className="w-3.5 h-3.5" />
                    </IconButton>
                  }
                />
              )
            })}
            {data.invitations.map((invitation) => (
              <InvitationRow
                key={invitation.id}
                invitation={invitation}
                action={
                  <IconButton
                    size="sm"
                    flat
                    tone="danger"
                    tip={t('Thu hồi lời mời', 'Revoke invitation')}
                    disabled={revoke.isPending && revoke.variables === invitation.id}
                    onClick={() => handleRevoke(invitation.id)}
                  >
                    <TrashIcon className="w-3.5 h-3.5" />
                  </IconButton>
                }
              />
            ))}
          </ul>
        )}
        {actionError && <p className="err m-0 mt-2">{actionError}</p>}
      </div>

      <div className="modal-actions">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          {t('Xong', 'Done')}
        </Button>
      </div>
    </Modal>
  )
}
