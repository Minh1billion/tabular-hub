import { CSSProperties, Fragment, PointerEvent as ReactPointerEvent, ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon } from '@/shared/components/ui/icons'
import { SAMPLE_CSV, TOUR_STEPS, TourContext, TourStep, targetsOf } from './steps'

const POPOVER_W = 340
const POPOVER_H = 190
const GAP = 16
const PAD = 6
const MASK_ID = 'tour-mask'

interface TourOverlayProps {
  step: TourStep
  index: number
  ctx: TourContext
  onGoTo: (index: number) => void
  onStop: () => void
  onFill: () => void
}

interface Box {
  top: number
  left: number
  width: number
  height: number
}

function toBox(rect: DOMRect): Box {
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
}

function sameBoxes(a: Box[], b: Box[]) {
  return a.length === b.length && a.every((box, i) => box.top === b[i].top && box.left === b[i].left && box.width === b[i].width && box.height === b[i].height)
}

function renderRich(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .filter(Boolean)
    .map((part, i) => {
      if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
      if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
      return <Fragment key={i}>{part}</Fragment>
    })
}

function ensureOpen(step: TourStep) {
  if (step.closeInspectors) {
    document.querySelector<HTMLButtonElement>('[data-tour="ri-close"]')?.click()
  }
  if (step.ensureSidebar) {
    const rail = document.querySelector<HTMLButtonElement>(`[data-tour="rail-${step.ensureSidebar}"]`)
    if (rail && rail.getAttribute('aria-pressed') !== 'true') rail.click()
  }
  if (step.ensureDock) {
    const tab = document.querySelector<HTMLButtonElement>(`[data-tour="dock-${step.ensureDock}"]`)
    if (tab && !tab.classList.contains('on')) tab.click()
  }
}

function downloadSample() {
  const url = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'sample_products.csv'
  link.click()
  URL.revokeObjectURL(url)
}

function placePopover(boxes: Box[], modalOpen: boolean): CSSProperties {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (boxes.length === 0) return { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
  if (modalOpen) return { right: 20, bottom: 20 }

  const [box] = boxes
  const big = boxes.length > 1 || box.width * box.height > vw * vh * 0.35
  // Big or multi-part targets (the canvas): park the popover in the top-right corner so it never
  // sits on top of the nodes and handles the user has to work with. It can also be dragged.
  if (big) return { right: 16, top: 68 }

  const clampTop = (top: number) => Math.min(Math.max(12, top), vh - POPOVER_H - 12)
  const clampLeft = (left: number) => Math.min(Math.max(12, left), vw - POPOVER_W - 12)
  const centerY = box.top + box.height / 2 - POPOVER_H / 2
  const centerX = box.left + box.width / 2 - POPOVER_W / 2

  if (box.left + box.width + GAP + POPOVER_W <= vw) return { left: box.left + box.width + GAP, top: clampTop(centerY) }
  if (box.left - GAP - POPOVER_W >= 0) return { left: box.left - GAP - POPOVER_W, top: clampTop(centerY) }
  if (box.top + box.height + GAP + POPOVER_H <= vh) return { left: clampLeft(centerX), top: box.top + box.height + GAP }
  if (box.top - GAP - POPOVER_H >= 0) return { left: clampLeft(centerX), top: box.top - GAP - POPOVER_H }
  return { right: 16, top: 68 }
}

export function TourOverlay({ step, index, ctx, onGoTo, onStop, onFill }: TourOverlayProps) {
  const [boxes, setBoxes] = useState<Box[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [eventDone, setEventDone] = useState(false)
  const [shift, setShift] = useState({ x: 0, y: 0 })
  const done = (step.isDone ? step.isDone(ctx) : false) || eventDone
  const total = TOUR_STEPS.length
  const isLast = index === total - 1
  const targets = targetsOf(step)

  useEffect(() => {
    document.body.classList.add('tour-active')
    return () => document.body.classList.remove('tour-active')
  }, [])

  useEffect(() => {
    setShift({ x: 0, y: 0 })
    setEventDone(false)
    if (!step.doneEvent) return
    const handler = () => setEventDone(true)
    window.addEventListener(step.doneEvent, handler)
    return () => window.removeEventListener(step.doneEvent as string, handler)
  }, [step])

  useEffect(() => {
    const timer = setTimeout(() => ensureOpen(step), 60)
    return () => clearTimeout(timer)
  }, [step])

  useEffect(() => {
    function measure() {
      const next = targetsOf(step)
        .map((selector) => document.querySelector(selector))
        .filter((el): el is Element => Boolean(el))
        .map((el) => toBox(el.getBoundingClientRect()))
        .filter((box) => box.width > 0 && box.height > 0)
      setBoxes((current) => (sameBoxes(current, next) ? current : next))
      setModalOpen(Boolean(document.querySelector('[role="dialog"][aria-modal="true"]')))
    }
    measure()
    const timer = setInterval(measure, 200)
    window.addEventListener('resize', measure)
    return () => {
      clearInterval(timer)
      window.removeEventListener('resize', measure)
    }
  }, [step])

  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => onGoTo(index + 1), 700)
    return () => clearTimeout(timer)
  }, [done, index, onGoTo])

  useEffect(() => {
    if (!step.advanceOnClick || targets.length === 0) return
    const selector = targets[0]
    function onClick(event: MouseEvent) {
      const target = event.target as Element | null
      if (target?.closest(selector)) setTimeout(() => onGoTo(index + 1), 200)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [step, index, onGoTo])

  function startDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return
    event.preventDefault()
    const startX = event.clientX
    const startY = event.clientY
    const start = shift
    function onMove(move: PointerEvent) {
      setShift({ x: start.x + move.clientX - startX, y: start.y + move.clientY - startY })
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const centered = targets.length === 0
  const waiting = !centered && boxes.length === 0
  const manual = !step.isDone && !step.advanceOnClick && !step.doneEvent
  const popStyle = { ...placePopover(centered ? [] : boxes, modalOpen), translate: `${shift.x}px ${shift.y}px` } as CSSProperties

  return createPortal(
    <div className="tour-layer" aria-live="polite">
      {centered && <div className="tour-dim" />}
      {!centered && boxes.length > 0 && !modalOpen && (
        <>
          <svg className="tour-mask" aria-hidden="true">
            <defs>
              <mask id={MASK_ID}>
                <rect width="100%" height="100%" fill="white" />
                {boxes.map((box, i) => (
                  <rect key={i} x={box.left - PAD} y={box.top - PAD} width={box.width + PAD * 2} height={box.height + PAD * 2} rx="12" fill="black" />
                ))}
              </mask>
            </defs>
            <rect width="100%" height="100%" className="tour-mask-fill" mask={`url(#${MASK_ID})`} />
          </svg>
          {boxes.map((box, i) => (
            <div
              key={i}
              className="tour-spot"
              style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }}
            />
          ))}
        </>
      )}

      <div className="tour-pop" style={popStyle} role="dialog" aria-label="Guided tour">
        <div className="tour-top" onPointerDown={startDrag} title="Drag to move">
          <span className="tour-count">
            Step {index + 1} of {total}
          </span>
          <button type="button" className="tour-x" onClick={onStop}>
            Skip tour
          </button>
        </div>
        <h4>{step.title}</h4>
        <p>{renderRich(step.body)}</p>
        {waiting && <p className="tour-note">Waiting for this part of the screen to appear…</p>}

        {(step.action === 'download-sample' || step.action === 'fill-params') && (
          <div className="tour-actions">
            {step.action === 'download-sample' && (
              <Button type="button" variant="outline" size="sm" onClick={downloadSample}>
                Download sample_products.csv
              </Button>
            )}
            {step.action === 'fill-params' && (
              <Button type="button" variant="outline" size="sm" onClick={onFill}>
                Fill parameters for me
              </Button>
            )}
          </div>
        )}

        <div className="tour-foot">
          <button type="button" className="tour-back" disabled={index === 0} onClick={() => onGoTo(index - 1)}>
            Back
          </button>
          {done ? (
            <span className="tour-done">
              <CheckIcon className="w-4 h-4" /> Done
            </span>
          ) : (
            <Button type="button" size="sm" variant={manual ? 'primary' : 'ghost'} onClick={() => (isLast ? onGoTo(total) : onGoTo(index + 1))}>
              {isLast ? 'Finish' : manual ? (index === 0 ? 'Start' : 'Next') : 'Skip step'}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
