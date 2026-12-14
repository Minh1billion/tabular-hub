import { Link, useLocation } from 'react-router-dom'
import { BookIcon, CardIcon, GridIcon } from '@/shared/components/ui/icons'
import { LanguageToggle } from '@/shared/components/ui/LanguageToggle'
import { ThemeToggle } from '@/shared/components/ui/ThemeToggle'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
import { cn } from '@/shared/lib/cn'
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
  const { auth_enabled, billing_enabled } = useFeatures()
  const isMobile = useIsMobile()
  const { t } = useLocale()
  const inWorkspaceEditor = pathname.startsWith('/app/')
  const inWorkspaces = pathname === '/app'
  const inBilling = pathname.startsWith('/billing')
  const plansLabel = t('Gói', 'Plans')
  const guideLabel = t('Hướng dẫn', 'Guide')
  const hasUserMenu = auth_enabled || billing_enabled
  const inlinePrefs = !isMobile || !hasUserMenu
  const prefs = (
    <>
      <LanguageToggle compact={inlinePrefs && isMobile} />
      <ThemeToggle compact={inlinePrefs && isMobile} />
    </>
  )

  return (
    <header className={cn('topbar', inWorkspaceEditor && 'wide')}>
      <Brand />

      <nav className="nav-links" aria-label={t('Điều hướng', 'Navigation')}>
        <Link to="/app" aria-label="Workspaces" aria-current={inWorkspaces ? 'page' : undefined}>
          <GridIcon className="w-4 h-4" />
          <span className="nav-label">Workspaces</span>
        </Link>
        {billing_enabled && !(isMobile && inWorkspaceEditor) && (
          <Link to="/billing" aria-label={plansLabel} aria-current={inBilling ? 'page' : undefined}>
            <CardIcon className="w-4 h-4" />
            <span className="nav-label">{plansLabel}</span>
          </Link>
        )}
        {(inWorkspaces || inBilling) && (
          <Link to="/guide" aria-label={guideLabel}>
            <BookIcon className="w-4 h-4" />
            <span className="nav-label">{guideLabel}</span>
          </Link>
        )}
        {inWorkspaceEditor && <WorkspaceSwitcher />}
      </nav>

      <div className="topbar-spacer" />

      <div ref={slotRef} className="topbar-slot" />

      {inWorkspaceEditor && <span className="topbar-sep" aria-hidden="true" />}

      {!inWorkspaceEditor && <HelpMenu />}
      {billing_enabled && !(isMobile && inWorkspaceEditor) && <UsageTracker />}
      {inlinePrefs && prefs}

      <UserMenu preferences={isMobile ? prefs : undefined} />
    </header>
  )
}
