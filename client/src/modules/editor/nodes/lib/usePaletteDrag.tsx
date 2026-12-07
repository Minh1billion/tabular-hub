import { CSSProperties, PointerEvent as ReactPointerEvent, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/shared/lib/cn'
import { NodeIcon } from '../icons'
import { isMobileViewport } from '@/shared/hooks/useIsMobile'

export const NODE_DROP_EVENT = 'palette-node-drop'
export const NODE_ADDED_EVENT = 'palette-node-added'
const TAP_OFFSET_STEP = 28
const TAP_OFFSET_CYCLE = 6
let tapCount = 0
export const NODE_WIDTH = 110
export const NODE_TILE = 56

export interface PaletteDrop {
  nodeType: string
  label?: string
  params?: Record<string, unknown>
  x: number
  y: number
  width: number
}

interface DragState {
  x: number
  y: number
  over: boolean
}

interface Options {
  nodeType: string
  label: string
  category: string
  params?: Record<string, unknown>
  onStart?: () => void
}

export function usePaletteDrag({ nodeType, label, category, params, onStart }: Options) {
  const [drag, setDrag] = useState<DragState | null>(null)
  const width = NODE_WIDTH
  const lastPointer = useRef<string>('mouse')

  function onClick(event: React.MouseEvent) {
    if ((event.target as HTMLElement).closest('button')) return
    if (lastPointer.current !== 'touch' && !isMobileViewport()) return
    const canvas = document.querySelector('.ed-canvas')?.getBoundingClientRect()
    if (!canvas) return
    const shift = (tapCount++ % TAP_OFFSET_CYCLE) * TAP_OFFSET_STEP
    const x = canvas.left + canvas.width / 2 + shift - (TAP_OFFSET_CYCLE * TAP_OFFSET_STEP) / 2
    const y = canvas.top + canvas.height * 0.3 + shift
    window.dispatchEvent(new CustomEvent<PaletteDrop>(NODE_DROP_EVENT, { detail: { nodeType, label, params, x, y, width } }))
    window.dispatchEvent(new Event(NODE_ADDED_EVENT))
  }

  function onPointerDown(event: ReactPointerEvent) {
    lastPointer.current = event.pointerType
    if (event.pointerType === 'touch' || isMobileViewport()) return
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    const startX = event.clientX
    const startY = event.clientY
    let active = false

    const isOver = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest('.ed-canvas')

    const move = (e: PointerEvent) => {
      if (!active && Math.hypot(e.clientX - startX, e.clientY - startY) < 5) return
      if (!active) {
        active = true
        onStart?.()
        document.body.classList.add('pal-dragging')
      }
      setDrag({ x: e.clientX, y: e.clientY, over: isOver(e.clientX, e.clientY) })
    }

    const end = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      document.body.classList.remove('pal-dragging')
      if (active) {
        const swallow = (ev: Event) => ev.stopPropagation()
        window.addEventListener('click', swallow, { capture: true, once: true })
        window.setTimeout(() => window.removeEventListener('click', swallow, true), 0)
        if (e.type === 'pointerup' && isOver(e.clientX, e.clientY)) {
          window.dispatchEvent(
            new CustomEvent<PaletteDrop>(NODE_DROP_EVENT, { detail: { nodeType, label, params, x: e.clientX, y: e.clientY, width } }),
          )
        }
      }
      setDrag(null)
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const ghost = drag
    ? createPortal(
        <div className={cn('nx-ghost', drag.over && 'over')} data-cat={category} style={{ left: drag.x, top: drag.y } as CSSProperties}>
          <NodeIcon type={nodeType} category={category} className="nx-icon" />
        </div>,
        document.body,
      )
    : null

  return { drag, ghost, onPointerDown, onClick }
}
