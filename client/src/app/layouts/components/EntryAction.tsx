import { Link } from 'react-router-dom'
import { ArrowRightIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { useCurrentUser } from '@/modules/auth/hooks'
import { useLoginModal } from '@/modules/auth/components/LoginModal'

interface EntryActionProps {
  size: 'md' | 'lg'
  label: string
}

export function EntryAction({ size, label }: EntryActionProps) {
  const { t } = useLocale()
  const { data: user } = useCurrentUser({ silent: true })
  const { open } = useLoginModal()
  const cls = `btn btn-primary btn-${size}`

  if (user) {
    return (
      <Link to="/app" className={cls}>
        {t('Mở Workspaces', 'Open workspaces')}
        <ArrowRightIcon className="w-4 h-4" />
      </Link>
    )
  }

  return (
    <button type="button" className={cls} onClick={open}>
      {label}
      <ArrowRightIcon className="w-4 h-4" />
    </button>
  )
}
