import { Link } from 'react-router-dom'
import { LanguageToggle } from '@/shared/components/ui/LanguageToggle'
import { ThemeToggle } from '@/shared/components/ui/ThemeToggle'
import { BookIcon, CardIcon, ExternalIcon, GitHubIcon, GridIcon } from '@/shared/components/ui/icons'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { useFeatures } from '@/modules/features/hooks'
import { useCurrentUser } from '@/modules/auth/hooks'
import { useLoginModal } from '@/modules/auth/components/LoginModal'
import { HUB_REPO_URL } from '@/app/lib/links'
import { Brand } from './Brand'
import { EntryAction } from './EntryAction'
import { UserMenu } from './UserMenu'

export type PublicPage = 'home' | 'guide'

export function PublicHeader({ current }: { current: PublicPage }) {
  const { t } = useLocale()
  const isMobile = useIsMobile()
  const { data: user } = useCurrentUser({ silent: true })
  const { open } = useLoginModal()
  const { billing_enabled } = useFeatures()

  return (
    <header className="hm-nav">
      <div className="hm-nav-in">
        <Brand />
        <nav className="nav-links">
          {user ? (
            <Link to="/app">
              <GridIcon className="w-4 h-4" />
              Workspaces
            </Link>
          ) : (
            <button type="button" onClick={open}>
              <GridIcon className="w-4 h-4" />
              Workspaces
            </button>
          )}
          <Link to="/guide" aria-current={current === 'guide' ? 'page' : undefined}>
            <BookIcon className="w-4 h-4" />
            {t('Hướng dẫn', 'Guide')}
          </Link>
          {current === 'home' && billing_enabled && (
            <Link to="/billing">
              <CardIcon className="w-4 h-4" />
              {t('Gói', 'Plans')}
            </Link>
          )}
          <a href={HUB_REPO_URL} target="_blank" rel="noreferrer">
            <GitHubIcon className="w-4 h-4" />
            GitHub
            <ExternalIcon className="w-3 h-3 -ml-0.5 opacity-60" />
          </a>
        </nav>
        <div className="hm-nav-end">
          <LanguageToggle compact={isMobile} />
          <ThemeToggle compact={isMobile} />
          {user ? <UserMenu /> : <EntryAction size="md" label={t('Đăng nhập', 'Sign in')} />}
        </div>
      </div>
    </header>
  )
}
