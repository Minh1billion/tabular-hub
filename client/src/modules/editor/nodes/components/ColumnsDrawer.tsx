import { ReactNode, RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from '@/shared/components/ui/IconButton'
import { CloseIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'

const WIDTH = 280
const GAP = 10
const EDGE = 8
const MIN_HEIGHT = 160

interface ColumnsDrawerProps {
  anchor: RefObject<HTMLElement | null>
  title: string
  meta?: ReactNode
  stale?: boolean
  onClose: () => void
  children: ReactNode
}

export function ColumnsDrawer({ anchor, title, meta, stale, onClose, children }: ColumnsDrawerProps) {
  const { t } = useLocale()
  const ref = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    let frame = 0
    function place() {
      frame = requestAnimationFrame(place)
      const host = anchor.current?.closest<HTMLElement>('.fi')
      const area = document.querySelector('.ed-canvas')?.getBoundingClientRect()
      if (!box || !host || !area) return
      const rect = host.getBoundingClientRect()
      const far = host.dataset.side === 'left' ? 'left' : 'right'
      const room = (far === 'left' ? rect.left - area.left : area.right - rect.right) - GAP - EDGE
      if (room >= WIDTH) {
        const top = Math.max(area.top + EDGE, rect.top)
        box.dataset.mode = 'side'
        box.style.left = `${far === 'left' ? rect.left - GAP - WIDTH : rect.right + GAP}px`
        box.style.top = `${top}px`
        box.style.width = `${WIDTH}px`
        box.style.height = ''
        box.style.maxHeight = `${Math.max(MIN_HEIGHT, area.bottom - EDGE - top)}px`
      } else {
        box.dataset.mode = 'overlay'
        box.style.left = `${rect.left}px`
        box.style.top = `${rect.top}px`
        box.style.width = `${rect.width}px`
        box.style.height = `${rect.height}px`
        box.style.maxHeight = ''
      }
      box.dataset.ready = 'true'
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [anchor])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return createPortal(
    <aside ref={ref} className={cn('sd-drawer', stale && 'stale')} aria-label={title}>
      <header className="sd-drawer-head">
        <span className="sd-title">{title}</span>
        <span className="sd-meta">{meta}</span>
        <IconButton size="sm" flat tip={t('Đóng', 'Close')} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div className="sd-drawer-body thin-scrollbar">{children}</div>
    </aside>,
    document.body,
  )
}
