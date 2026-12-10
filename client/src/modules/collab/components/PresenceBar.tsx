import { Avatar } from '@/shared/components/ui/Avatar'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { userColor, userLabel } from '../lib/colors'
import { CollabStatus, CollabUser } from '../types'

const MAX_VISIBLE = 4

interface PresenceBarProps {
  users: CollabUser[]
  meId?: string
  status: CollabStatus
}

export function PresenceBar({ users, meId, status }: PresenceBarProps) {
  const { t } = useLocale()
  const others = users.filter((user) => user.id !== meId).sort((a, b) => a.id.localeCompare(b.id))
  const offline = status !== 'open'
  if (others.length === 0 && !offline) return null

  const visible = others.slice(0, MAX_VISIBLE)
  const hidden = others.length - visible.length

  return (
    <div className={cn('presence', offline && 'offline')} aria-label={t('Những người khác đang trong Workspace này', 'Other people in this workspace')}>
      {offline && <span className="presence-state">{t('Đang kết nối lại…', 'Reconnecting…')}</span>}
      <ul className="presence-list">
        {visible.map((user) => (
          <li key={user.id} className="presence-item" style={{ ['--user' as string]: userColor(user.id) }} title={userLabel(user)}>
            <Avatar name={userLabel(user)} imageUrl={user.avatar_url} size={24} />
          </li>
        ))}
        {hidden > 0 && <li className="presence-more">+{hidden}</li>}
      </ul>
    </div>
  )
}
