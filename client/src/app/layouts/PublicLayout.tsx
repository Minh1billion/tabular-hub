import { Outlet, useLocation } from 'react-router-dom'
import { PublicHeader } from './components/PublicHeader'

export function PublicLayout() {
  const { pathname } = useLocation()
  const current = pathname.startsWith('/guide') ? 'guide' : 'home'

  return (
    <div className="pub">
      <PublicHeader current={current} />
      <div className="pub-body" key={pathname}>
        <Outlet />
      </div>
    </div>
  )
}
