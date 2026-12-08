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

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

const ROLE_LABELS: Record<AssignableWorkspaceRole, string> = {
  member: 'Can edit',
  viewer: 'Can view',
}

const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as AssignableWorkspaceRole[]).map((value) => ({ value, label: ROLE_LABELS[value] }))

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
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
  const label = member.display_name || member.email
  return (
    <li className="sh-row">
      <Avatar name={label} imageUrl={member.avatar_url} size={30} />
      <div className="sh-who">
        <b>{label}</b>
        {member.display_name && <small>{member.email}</small>}
      </div>
      {roleControl ?? <Badge tone="team">Owner</Badge>}
      {action}
    </li>
  )
}

function InvitationRow({ invitation, action }: { invitation: WorkspaceInvitation; action: ReactNode }) {
  const expired = invitation.status === 'expired'
  return (
    <li className="sh-row">
      <Avatar name={invitation.email} size={30} />
      <div className="sh-who">
        <b>{invitation.email}</b>
        <small>{expired ? 'Invitation expired' : `Expires ${formatRelative(invitation.expires_at)}`}</small>
      </div>
      <Badge tone="personal">{ROLE_LABELS[invitation.role] ?? 'Can edit'}</Badge>
      <Badge tone={expired ? 'error' : 'pending'}>{expired ? 'Expired' : 'Pending'}</Badge>
      {action}
    </li>
  )
}

export function ShareDialog({ workspace, onClose }: ShareDialogProps) {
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
    if (!EMAIL_PATTERN.test(value)) {
      setFormError('Enter a valid email address.')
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
    <Modal title={`Share "${workspace.name}"`} onClose={onClose} className="sh-modal">
      <form onSubmit={handlePrepareInvite}>
        <div className="field">
          <label className="field-label" htmlFor="share-email">
            Invite by email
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
                <ul className="sh-suggest" role="listbox" aria-label="Suggested users">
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
                ariaLabel="Permission level"
                value={role}
                options={ROLE_OPTIONS}
                onChange={(value) => setRole(value as AssignableWorkspaceRole)}
              />
            </div>
            {!confirmTarget && (
              <Button type="submit" size="sm" disabled={!email.trim() || invite.isPending}>
                Invite
              </Button>
            )}
          </div>
          <span className="hint">
            Editors can modify pipelines, datasets, and runs. Viewers have read-only access. Only you can rename, delete, or share.
          </span>
        </div>

        {confirmTarget && (
          <div className="sh-confirm">
            <div className="sh-confirm-head">Confirm invitation</div>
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
                    ? `${confirmTarget.user.email} · Existing account (immediate access)`
                    : 'No account yet · Will get access on sign-in'}
                </small>
              </div>
              <Badge tone="team">{ROLE_LABELS[role]}</Badge>
            </div>
            <div className="sh-confirm-actions">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={invite.isPending}
                onClick={() => setConfirmTarget(null)}
              >
                Cancel
              </Button>
              <Button type="button" size="sm" loading={invite.isPending} onClick={handleConfirmInvite}>
                Confirm &amp; Invite
              </Button>
            </div>
          </div>
        )}

        {formError && <p className="err m-0 mb-3">{formError}</p>}
        {result && (
          <div className="sh-note">
            <p>
              {result.value.member
                ? `${result.email} now has "${ROLE_LABELS[result.role]}" access to this workspace.`
                : `Invitation created for ${result.email} (${ROLE_LABELS[result.role]}). They get access when they sign in with this email.`}
            </p>
            {!result.value.email_sent && (
              <p className="sh-warn">
                The email could not be sent.{' '}
                <button type="button" className="sh-link" onClick={() => copyLink(result.value.invite_url)}>
                  {copied ? 'Link copied' : 'Copy the link'}
                </button>{' '}
                and send it yourself.
              </p>
            )}
          </div>
        )}
      </form>

      <div className="sh-section">
        <h3>People with access</h3>
        {isLoading && <div className="skeleton" style={{ height: 96 }} />}
        {isError && (
          <p className="err m-0">
            {messageOf(error)}{' '}
            <button type="button" className="sh-link" onClick={() => refetch()}>
              Try again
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
                        ariaLabel={`Permission for ${member.display_name || member.email}`}
                        value={memberRole}
                        disabled={updating}
                        options={ROLE_OPTIONS}
                        onChange={(value) => handleRoleChange(member.user_id, value as AssignableWorkspaceRole)}
                      />
                    </div>
                  }
                  action={
                    <IconButton
                      size="sm"
                      flat
                      tone="danger"
                      tip="Remove access"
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
                    tip="Revoke invitation"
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
          Done
        </Button>
      </div>
    </Modal>
  )
}
