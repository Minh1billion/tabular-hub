import { Link, useLocation } from 'react-router-dom'
import { LanguageToggle } from '@/shared/components/ui/LanguageToggle'
import { ThemeToggle } from '@/shared/components/ui/ThemeToggle'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { useFeatures } from '@/modules/features/hooks'
import { UsageTracker } from '@/modules/billing/components/UsageTracker'
import { Brand } from './Brand'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'
import { UserMenu } from './UserMenu'
import { HelpMenu } from './HelpMenu'

interface AppHeaderProps {
  slotRef: (el: HTMLElement | null) => void
}

export function AppHeader({ slotRef }: AppHeaderProps) {
  const { pathname } = useLocation()
  const { billing_enabled } = useFeatures()
  const isMobile = useIsMobile()
  const { t } = useLocale()
  const inWorkspaceEditor = pathname.startsWith('/app/')
  const inWorkspaces = pathname === '/app'

  return (
    <header className="topbar">
      <nav className="crumbs" aria-label={t('Điều hướng', 'Breadcrumb')}>
        <Brand />

        {inWorkspaceEditor ? (
          <>
            <Link to="/app" className="topbar-crumb">
              Workspaces
            </Link>
            <WorkspaceSwitcher />
          </>
        ) : inWorkspaces ? (
          <h1 className="topbar-title">Workspaces</h1>
        ) : (
          <h1 className="topbar-title">{t('Gói & Thanh toán', 'Plan & Billing')}</h1>
        )}
      </nav>

      <div className="topbar-spacer" />

      <div ref={slotRef} className="topbar-slot" />

      {inWorkspaceEditor && <span className="topbar-sep" aria-hidden="true" />}

      {!inWorkspaceEditor && <HelpMenu />}
      {billing_enabled && <UsageTracker />}
      <LanguageToggle compact={isMobile} />
      <ThemeToggle compact={isMobile} />

      <UserMenu />
    </header>
  )
}
