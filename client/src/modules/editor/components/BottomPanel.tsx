import { PointerEvent as ReactPointerEvent, ReactNode, useRef, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { IconButton } from '@/shared/components/ui/IconButton'
import { ChevronIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'

const STORAGE_KEY_HEIGHT = 'bottomPanel.height.v2'
const MIN_HEIGHT = 180
const MAX_HEIGHT = 720
const DEFAULT_MIN = 340
const DEFAULT_MAX = 520
const RESERVED_HEIGHT = 220

function maxAllowedHeight() {
  return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, window.innerHeight - RESERVED_HEIGHT))
}

function defaultHeight() {
  const preferred = Math.min(DEFAULT_MAX, Math.max(DEFAULT_MIN, Math.round(window.innerHeight * 0.45)))
  return Math.min(preferred, maxAllowedHeight())
}

export interface BottomPanelTab {
  id: string
  label: string
  content: ReactNode
  badge?: boolean | number
  icon?: ReactNode
}

interface BottomPanelProps {
  tabs: BottomPanelTab[]
  open: boolean
  onOpenChange: (open: boolean) => void
  activeTabId: string
  onActiveTabChange: (tabId: string) => void
}

export function BottomPanel({ tabs, open, onOpenChange, activeTabId, onActiveTabChange }: BottomPanelProps) {
  const { t } = useLocale()
  const [height, setHeight] = useState(() => {
    const stored = Number(localStorage.getItem(STORAGE_KEY_HEIGHT))
    return stored >= MIN_HEIGHT && stored <= MAX_HEIGHT ? stored : defaultHeight()
  })
  const [resizing, setResizing] = useState(false)
  const heightRef = useRef(height)
  const maxAllowed = useRef(MAX_HEIGHT)

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault()
    setResizing(true)
    maxAllowed.current = maxAllowedHeight()
    event.currentTarget.setPointerCapture(event.pointerId)
    const startY = event.clientY
    const startHeight = height

    function onMove(e: PointerEvent) {
      const next = Math.min(maxAllowed.current, Math.max(MIN_HEIGHT, startHeight + (startY - e.clientY)))
      heightRef.current = next
      setHeight(next)
    }
    function onUp() {
      setResizing(false)
      localStorage.setItem(STORAGE_KEY_HEIGHT, String(heightRef.current))
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <section className="dock" data-tour="dock" aria-label={t('Bảng điều khiển', 'Panel')}>
      {open && <div className={cn('dock-grip', resizing && 'active')} onPointerDown={startResize} />}

      <div className="dock-bar">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            data-tour={`dock-${tab.id}`}
            className={cn('dock-tab', open && activeTabId === tab.id && 'on')}
            onClick={() => {
              if (open && activeTabId === tab.id) {
                onOpenChange(false)
                return
              }
              onActiveTabChange(tab.id)
              onOpenChange(true)
            }}
          >
            {tab.icon}
            {tab.label}
            {typeof tab.badge === 'number' ? <span className="count">{tab.badge}</span> : tab.badge && <span className="dot" />}
          </button>
        ))}
        <div className="spacer" />
        <IconButton size="sm" flat tip={open ? t('Thu gọn bảng', 'Collapse panel') : t('Mở rộng bảng', 'Expand panel')} onClick={() => onOpenChange(!open)}>
          <ChevronIcon className={cn('w-4 h-4 transition-transform duration-300', !open && 'rotate-180')} />
        </IconButton>
      </div>

      <div className={cn('dock-body', !resizing && 'animate', !open && 'closed')} style={{ height: open ? height : 0 }} aria-hidden={!open}>
        <div className="dock-scroll">
          {tabs.map((tab) => (
            <div key={tab.id} className={tab.id === activeTabId ? 'h-full' : 'hidden'}>
              {tab.content}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
