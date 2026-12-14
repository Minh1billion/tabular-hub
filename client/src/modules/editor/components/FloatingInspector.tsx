import { ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { cn } from '@/shared/lib/cn'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { IconButton } from '@/shared/components/ui/IconButton'
import { CloseIcon } from '@/shared/components/ui/icons'

const GAP = 14
const EDGE = 8

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

interface FloatingInspectorProps {
  nodeId: string
  children: ReactNode
  title?: ReactNode
  category?: string
  onClose: () => void
}

export function FloatingInspector({ nodeId, children, title, category, onClose }: FloatingInspectorProps) {
  const { t } = useLocale()
  const isMobile = useIsMobile()
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    if (isMobile) {
      box.removeAttribute('style')
      return
    }
    let frame = 0
    function place() {
      frame = requestAnimationFrame(place)
      const node = document.querySelector(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`)?.getBoundingClientRect()
      const area = document.querySelector('.ed-canvas')?.getBoundingClientRect()
      if (!box || !node || !area) return
      box.style.maxHeight = `${area.height - EDGE * 2}px`
      const width = box.offsetWidth
      const height = box.offsetHeight
      const right = area.right - node.right - GAP
      const side = right >= width || right >= node.left - area.left - GAP ? 'right' : 'left'
      const wanted = side === 'right' ? node.right + GAP : node.left - GAP - width
      const left = clamp(wanted, area.left + EDGE, area.right - width - EDGE)
      const middle = node.top + node.height / 2
      const top = clamp(middle - 60, area.top + EDGE, area.bottom - height - EDGE)
      box.style.left = `${left}px`
      box.style.top = `${top}px`
      box.style.setProperty('--arrow', `${clamp(middle - top, 20, height - 20)}px`)
      box.dataset.side = Math.abs(left - wanted) < 1 && middle > area.top && middle < area.bottom ? side : 'none'
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [nodeId, isMobile])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if ((event.target as HTMLElement).closest('input, select, textarea, .overlay')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div ref={ref} className={cn('fi', isMobile && 'sheet')} data-cat={category}>
      <span className="fi-arrow" aria-hidden="true" />
      <div className="fi-head">
        {title ?? <span className="fi-title">{t('Thiết lập', 'Inspector')}</span>}
        <div className="fi-tools">
          <IconButton size="sm" flat tip={t('Đóng', 'Close')} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
      </div>
      <div className="fi-body">{children}</div>
    </div>
  )
}
