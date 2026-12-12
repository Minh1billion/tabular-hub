import { PointerEvent, PropsWithChildren, useRef } from 'react'

const MAX_OFFSET = 16

function soften(delta: number) {
  return MAX_OFFSET * Math.tanh(delta / MAX_OFFSET)
}

export function DragMark({ children }: PropsWithChildren) {
  const ref = useRef<HTMLElement>(null)
  const origin = useRef<{ x: number; y: number } | null>(null)

  const release = (event: PointerEvent<HTMLElement>) => {
    const node = ref.current
    if (!node || !origin.current) return
    origin.current = null
    if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId)
    node.classList.remove('dragging')
    node.style.transform = ''
  }

  return (
    <mark
      ref={ref}
      className="drag-mark"
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return
        origin.current = { x: event.clientX, y: event.clientY }
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.classList.add('dragging')
      }}
      onPointerMove={(event) => {
        if (!origin.current) return
        const dx = soften(event.clientX - origin.current.x)
        const dy = soften(event.clientY - origin.current.y)
        event.currentTarget.style.transform = `translate(${dx}px, ${dy}px)`
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {children}
    </mark>
  )
}
