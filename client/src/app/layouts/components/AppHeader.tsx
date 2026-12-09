import { Link, useLocation } from 'react-router-dom'
import { ThemeToggle } from '@/shared/components/ui/ThemeToggle'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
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
  const inWorkspaceEditor = pathname.startsWith('/app/')
  const inWorkspaces = pathname === '/app'

  return (
    <header className="topbar">
      <nav className="crumbs" aria-label="Breadcrumb">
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
          <h1 className="topbar-title">Plan &amp; Billing</h1>
        )}
      </nav>

      <div className="topbar-spacer" />

      <div ref={slotRef} className="topbar-slot" />

      {!inWorkspaceEditor && <HelpMenu />}
      {billing_enabled && <UsageTracker />}
      <ThemeToggle compact={isMobile} />

      <UserMenu />
    </header>
  )
}
