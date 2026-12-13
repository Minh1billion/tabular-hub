import { ReactNode, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar } from '@/shared/components/ui/Avatar'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { CardIcon, LogoutIcon } from '@/shared/components/ui/icons'
import { useClickOutside } from '@/shared/hooks/useClickOutside'
import { useLocale } from '@/shared/hooks/useLocale'
import { useCurrentUser, useLogout } from '@/modules/auth/hooks'
import { useFeatures } from '@/modules/features/hooks'

export function UserMenu({ preferences }: { preferences?: ReactNode }) {
  const navigate = useNavigate()
  const { t } = useLocale()
  const { auth_enabled, billing_enabled } = useFeatures()
  const { data: user } = useCurrentUser()
  const logout = useLogout()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  const displayName = user?.display_name ?? user?.email ?? 'U'

  if (!auth_enabled && !billing_enabled) return null

  function handleLogout() {
    setError(null)
    logout.mutate(undefined, {
      onSuccess: () => {
        setConfirm(false)
        navigate('/', { replace: true })
      },
      onError: (e) => setError(e instanceof Error ? e.message : t('Đăng xuất thất bại', 'Failed to log out')),
    })
  }

  return (
    <div ref={ref} className="user-menu">
      <button type="button" className="user-trigger" aria-label={t('Tài khoản', 'Account')} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        <Avatar name={displayName} imageUrl={user?.avatar_url} size={32} />
      </button>
      {open && (
        <div className="user-list" role="menu">
          <div className="user-info">
            <strong>{user?.display_name ?? t('Tài khoản', 'Account')}</strong>
            <small>{user?.email}</small>
          </div>
          {preferences && <div className="user-prefs">{preferences}</div>}
          {billing_enabled && (
            <Link to="/billing" role="menuitem" onClick={() => setOpen(false)}>
              <CardIcon className="w-4 h-4" />
              {t('Gói & Thanh toán', 'Plan & Billing')}
            </Link>
          )}
          {auth_enabled && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                setError(null)
                setConfirm(true)
              }}
            >
              <LogoutIcon className="w-4 h-4" />
              {t('Đăng xuất', 'Log out')}
            </button>
          )}
        </div>
      )}

      {confirm && (
        <ConfirmDialog
          title={t('Đăng xuất', 'Log out')}
          description={t('Bạn có chắc chắn muốn đăng xuất khỏi tài khoản không?', 'Are you sure you want to log out of your account?')}
          confirmLabel={t('Đăng xuất', 'Log out')}
          confirmVariant="primary"
          isLoading={logout.isPending}
          error={error}
          onConfirm={handleLogout}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  )
}
