import { Link } from 'react-router-dom'
import { BookIcon, CubeIcon, GitHubIcon, HelpIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { DOCS_URL, ENGINE_REPO_URL, HUB_REPO_URL } from '@/app/lib/links'
import { ActionMenu, ActionMenuItem } from './ActionMenu'

export type HelpMenuItem = ActionMenuItem

interface HelpMenuProps {
  items?: HelpMenuItem[]
}

export function HelpMenu({ items = [] }: HelpMenuProps) {
  const { t } = useLocale()

  return (
    <ActionMenu icon={<HelpIcon className="w-4 h-4" />} label={t('Trợ giúp & tài liệu', 'Help & resources')} items={items}>
      <Link role="menuitem" to="/guide" target="_blank">
        <BookIcon className="w-4 h-4" />
        {t('Hướng dẫn sử dụng', 'User guide')}
      </Link>
      <div className="menu-sep" role="separator" />
      <a role="menuitem" href={DOCS_URL} target="_blank" rel="noreferrer">
        <CubeIcon className="w-4 h-4" />
        {t('Tài liệu thư viện lõi', 'Engine documentation')}
      </a>
      <a role="menuitem" href={ENGINE_REPO_URL} target="_blank" rel="noreferrer">
        <GitHubIcon className="w-4 h-4" />
        {t('Thư viện lõi trên GitHub', 'Core library on GitHub')}
      </a>
      <div className="menu-sep" role="separator" />
      <a role="menuitem" href={HUB_REPO_URL} target="_blank" rel="noreferrer">
        <GitHubIcon className="w-4 h-4" />
        {t('Ứng dụng trên GitHub', 'Application on GitHub')}
      </a>
    </ActionMenu>
  )
}
