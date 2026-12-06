import { ReactNode, useRef, useState } from 'react'
import { BookIcon, GitHubIcon, HelpIcon } from '@/shared/components/ui/icons'
import { useClickOutside } from '@/shared/hooks/useClickOutside'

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
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)

  return (
    <div ref={ref} className="user-menu help-menu">
      <button
        type="button"
        className="icon-btn sm help-btn tip-host"
        data-tip="Help & resources"
        data-side="bottom"
        aria-label="Help and resources"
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
            Documentation
          </a>
          <a role="menuitem" href={ENGINE_REPO_URL} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <GitHubIcon className="w-4 h-4" />
            Core library on GitHub
          </a>
          <a role="menuitem" href={HUB_REPO_URL} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <GitHubIcon className="w-4 h-4" />
            Application on GitHub
          </a>
        </div>
      )}
    </div>
  )
}
