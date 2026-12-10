import { ReactNode, useRef, useState } from 'react'
import { BookIcon, GitHubIcon, HelpIcon } from '@/shared/components/ui/icons'
import { useClickOutside } from '@/shared/hooks/useClickOutside'
import { useLocale } from '@/shared/hooks/useLocale'

const ENGINE_REPO_URL = 'https://github.com/Minh1billion/tabular-manner'
const HUB_REPO_URL = 'https://github.com/Minh1billion/tabular-hub'
const DOCS_URL = 'https://minh1billion.github.io/tabular-manner/'

export interface HelpMenuItem {
  label: string
  icon: ReactNode
  onSelect: () => void
}

interface HelpMenuProps {
  items?: HelpMenuItem[]
}

export function HelpMenu({ items = [] }: HelpMenuProps) {
  const { t } = useLocale()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  const tipLabel = t('Trợ giúp & tài liệu', 'Help & resources')

  return (
    <div ref={ref} className="user-menu help-menu">
      <button
        type="button"
        className="icon-btn sm help-btn tip-host"
        data-tip={tipLabel}
        data-side="bottom"
        aria-label={tipLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
      >
        <HelpIcon className="w-4 h-4" />
      </button>
      {open && (
        <div className="user-list help-list" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
          {items.length > 0 && <div className="menu-sep" role="separator" />}
          <a role="menuitem" href={DOCS_URL} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <BookIcon className="w-4 h-4" />
            {t('Tài liệu hướng dẫn', 'Documentation')}
          </a>
          <a role="menuitem" href={ENGINE_REPO_URL} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <GitHubIcon className="w-4 h-4" />
            {t('Thư viện lõi trên GitHub', 'Core library on GitHub')}
          </a>
          <a role="menuitem" href={HUB_REPO_URL} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <GitHubIcon className="w-4 h-4" />
            {t('Ứng dụng trên GitHub', 'Application on GitHub')}
          </a>
        </div>
      )}
    </div>
  )
}
