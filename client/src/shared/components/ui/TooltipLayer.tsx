import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Side = 'top' | 'right' | 'bottom' | 'left'

interface Active {
  el: HTMLElement
  text: string
  side: Side
}

interface Point {
  left: number
  top: number
}

const SELECTOR = '.tip-host[data-tip]'
const SHOW_DELAY = 300
const GAP = 8
const EDGE = 8
const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

function sideOf(el: HTMLElement): Side {
  const value = el.dataset.side
  return value === 'right' || value === 'bottom' || value === 'left' ? value : 'top'
}

function place(anchor: DOMRect, width: number, height: number, preferred: Side): Point {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const fits = (side: Side) => {
    if (side === 'top') return anchor.top - GAP - height >= EDGE
    if (side === 'bottom') return anchor.bottom + GAP + height <= vh - EDGE
    if (side === 'left') return anchor.left - GAP - width >= EDGE
    return anchor.right + GAP + width <= vw - EDGE
  }
  const side = fits(preferred) ? preferred : fits(OPPOSITE[preferred]) ? OPPOSITE[preferred] : preferred
  let left: number
  let top: number
  if (side === 'top' || side === 'bottom') {
    left = anchor.left + anchor.width / 2 - width / 2
    top = side === 'top' ? anchor.top - GAP - height : anchor.bottom + GAP
  } else {
    top = anchor.top + anchor.height / 2 - height / 2
    left = side === 'left' ? anchor.left - GAP - width : anchor.right + GAP
  }
  return {
    left: Math.min(Math.max(EDGE, left), Math.max(EDGE, vw - width - EDGE)),
    top: Math.min(Math.max(EDGE, top), Math.max(EDGE, vh - height - EDGE)),
  }
}

export function TooltipLayer() {
  const [active, setActive] = useState<Active | null>(null)
  const [point, setPoint] = useState<Point | null>(null)
  const activeRef = useRef<Active | null>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)

  activeRef.current = active

  useEffect(() => {
    let timer = 0

    function hide() {
      window.clearTimeout(timer)
      if (activeRef.current) setActive(null)
    }

    function show(el: HTMLElement, immediate: boolean) {
      window.clearTimeout(timer)
      const open = () => {
        const text = el.dataset.tip
        if (text) setActive({ el, text, side: sideOf(el) })
      }
      if (immediate) open()
      else timer = window.setTimeout(open, SHOW_DELAY)
    }

    function targetOf(event: Event) {
      return event.target instanceof Element ? event.target.closest<HTMLElement>(SELECTOR) : null
    }

    function onOver(event: PointerEvent) {
      if (event.pointerType !== 'mouse') return
      const el = targetOf(event)
      if (!el || activeRef.current?.el === el) return
      show(el, false)
    }

    function onOut(event: PointerEvent) {
      const el = targetOf(event)
      if (!el) return
      const next = event.relatedTarget
      if (next instanceof Node && el.contains(next)) return
      hide()
    }

    function onFocusIn(event: FocusEvent) {
      const el = targetOf(event)
      if (el && el.matches(':focus-visible')) show(el, true)
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') hide()
    }

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', hide)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('wheel', hide, { passive: true })
    window.addEventListener('blur', hide)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('wheel', hide)
      window.removeEventListener('blur', hide)
    }
  }, [])

  useLayoutEffect(() => {
    if (!active) {
      setPoint(null)
      return
    }
    let frame = 0
    function update() {
      const bubble = bubbleRef.current
      if (!active) return
      if (!active.el.isConnected) {
        setActive(null)
        return
      }
      if (bubble) {
        const next = place(active.el.getBoundingClientRect(), bubble.offsetWidth, bubble.offsetHeight, active.side)
        setPoint((prev) => (prev && prev.left === next.left && prev.top === next.top ? prev : next))
      }
      frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  }, [active])

  if (!active) return null

  return createPortal(
    <div
      ref={bubbleRef}
      role="tooltip"
      className="tip-bubble"
      style={{ left: point?.left ?? 0, top: point?.top ?? 0, visibility: point ? 'visible' : 'hidden' }}
    >
      {active.text}
    </div>,
    document.body,
  )
}
