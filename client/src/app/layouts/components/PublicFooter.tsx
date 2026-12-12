import { Link } from 'react-router-dom'
import logo from '@/assets/logo.svg'
import { useLocale } from '@/shared/hooks/useLocale'
import { useCurrentUser } from '@/modules/auth/hooks'
import { useLoginModal } from '@/modules/auth/components/LoginModal'
import { DOCS_URL, ENGINE_REPO_URL, HUB_REPO_URL, ISSUES_URL } from '@/app/lib/links'
import { PublicPage } from './PublicHeader'
import { Wordmark } from './Wordmark'

export function PublicFooter({ current }: { current: PublicPage }) {
  const { t } = useLocale()
  const { data: user } = useCurrentUser({ silent: true })
  const { open } = useLoginModal()

  return (
    <footer className="hm-foot">
      <div className="hm-foot-in">
        <div className="hm-foot-brand">
          <img src={logo} alt="" />
          <Wordmark />
          <small>{t('Giấy phép MIT', 'MIT licensed')}</small>
        </div>
        <nav>
          {current === 'home' ? <Link to="/guide">{t('Hướng dẫn', 'Guide')}</Link> : <Link to="/">{t('Trang chủ', 'Home')}</Link>}
          <a href={DOCS_URL} target="_blank" rel="noreferrer">
            {t('Tài liệu thư viện', 'Engine docs')}
          </a>
          <a href={ENGINE_REPO_URL} target="_blank" rel="noreferrer">
            {t('Thư viện lõi', 'Core library')}
          </a>
          <a href={HUB_REPO_URL} target="_blank" rel="noreferrer">
            {t('Ứng dụng', 'Application')}
          </a>
          <a href={ISSUES_URL} target="_blank" rel="noreferrer">
            {t('Báo lỗi', 'Report an issue')}
          </a>
          {user ? (
            <Link to="/app">{t('Mở Workspaces', 'Open workspaces')}</Link>
          ) : (
            <button type="button" onClick={open}>
              {t('Đăng nhập', 'Sign in')}
            </button>
          )}
        </nav>
      </div>
    </footer>
  )
}
