import { Link, useLocation } from 'react-router-dom'
import logo from '@/assets/logo.svg'
import { UsageTracker } from '@/modules/billing/components/UsageTracker'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'
import { UserMenu } from './UserMenu'
import { HelpMenu } from './HelpMenu'

interface AppHeaderProps {
  slotRef: (el: HTMLElement | null) => void
}

export function AppHeader({ slotRef }: AppHeaderProps) {
  const { pathname } = useLocation()
  const inWorkspaceEditor = pathname.startsWith('/app/')
  const inWorkspaces = pathname === '/app'

  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="Tabular Hub home">
        <img src={logo} alt="" />
        <span>
          Tabular<b>Hub</b>
        </span>
      </Link>

      <span className="crumb-sep">/</span>
      {inWorkspaceEditor ? (
        <>
          <Link to="/app" className="topbar-crumb">
            Workspaces
          </Link>
          <span className="crumb-sep">/</span>
          <WorkspaceSwitcher />
        </>
      ) : inWorkspaces ? (
        <h1 className="topbar-title">Workspaces</h1>
      ) : (
        <h1 className="topbar-title">Plan &amp; billing</h1>
      )}

      <div className="topbar-spacer" />

      <div ref={slotRef} className="topbar-slot" />

      {!inWorkspaceEditor && <HelpMenu />}
      <UsageTracker />

      <UserMenu />
    </header>
  )
}
