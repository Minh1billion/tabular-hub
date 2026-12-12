import { Link } from 'react-router-dom'
import { BookIcon, GitHubIcon, HelpIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { ActionMenu, ActionMenuItem } from './ActionMenu'

const ENGINE_REPO_URL = 'https://github.com/Minh1billion/tabular-manner'
const HUB_REPO_URL = 'https://github.com/Minh1billion/tabular-hub'
const DOCS_URL = 'https://minh1billion.github.io/tabular-manner/'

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
      <a role="menuitem" href={DOCS_URL} target="_blank" rel="noreferrer">
        <BookIcon className="w-4 h-4" />
        {t('Tài liệu hướng dẫn', 'Documentation')}
      </a>
      <a role="menuitem" href={ENGINE_REPO_URL} target="_blank" rel="noreferrer">
        <GitHubIcon className="w-4 h-4" />
        {t('Thư viện lõi trên GitHub', 'Core library on GitHub')}
      </a>
      <a role="menuitem" href={HUB_REPO_URL} target="_blank" rel="noreferrer">
        <GitHubIcon className="w-4 h-4" />
        {t('Ứng dụng trên GitHub', 'Application on GitHub')}
      </a>
    </ActionMenu>
  )
}
