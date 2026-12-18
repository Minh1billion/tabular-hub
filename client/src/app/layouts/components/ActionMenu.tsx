import { ReactNode, useRef, useState } from 'react'
import { ChevronIcon } from '@/shared/components/ui/icons'
import { cn } from '@/shared/lib/cn'
import { useClickOutside } from '@/shared/hooks/useClickOutside'

export interface ActionMenuItem {
  label: string
  icon: ReactNode
  onSelect: () => void
  disabled?: boolean
  title?: string
}

interface ActionMenuProps {
  icon: ReactNode
  label: string
  text?: string
  itemsLabel?: string
  items?: ActionMenuItem[]
  children?: ReactNode
}

export function ActionMenu({ icon, label, text, itemsLabel, items = [], children }: ActionMenuProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)

  return (
    <div ref={ref} className="user-menu help-menu">
      <button
        type="button"
        className={text ? 'btn btn-outline btn-sm' : 'icon-btn sm help-btn tip-host'}
        data-tip={text ? undefined : label}
        data-side={text ? undefined : 'bottom'}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        {text}
        {text && <ChevronIcon className={cn('w-3 h-3 transition-transform', open && 'rotate-180')} />}
      </button>
      {open && (
        <div className="user-list help-list" role="menu" tabIndex={-1} onClick={() => setOpen(false)}>
          {itemsLabel && <span className="menu-label">{itemsLabel}</span>}
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled} title={item.title} onClick={item.onSelect}>
              {item.icon}
              {item.label}
            </button>
          ))}
          {items.length > 0 && children && <div className="menu-sep" role="separator" />}
          {children}
        </div>
      )}
    </div>
  )
}
