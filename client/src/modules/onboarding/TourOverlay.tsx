import { CSSProperties, Fragment, MutableRefObject, PointerEvent as ReactPointerEvent, ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon } from '@/shared/components/ui/icons'
import { SAMPLE_CSV, StepView, TOUR_STEPS, TourContext, TourStep, missingConnections, stepView, targetsOf } from './steps'

const POPOVER_W = 340
const POPOVER_H = 190
const BODY_STEPS = TOUR_STEPS.filter((item) => !item.bookend)
const GAP = 16
const PAD = 6
const MERGE_GAP = 2
const EDGE_MARGIN = 3
const DEMO_MS = 950
const MASK_ID = 'tour-mask'
const ARROW_ID = 'tour-arrow'

interface TourOverlayProps {
  step: TourStep
  index: number
  ctx: TourContext
  onGoTo: (index: number) => void
  onStop: () => void
  onAssist: (step: TourStep) => void
}

interface Box {
  top: number
  left: number
  width: number
  height: number
}

interface Point {
  x: number
  y: number
}

type Hint = { kind: 'click'; from: Point } | { kind: 'drag' | 'connect'; from: Point; to: Point }

function toBox(rect: DOMRect): Box {
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
}

function sameBoxes(a: Box[], b: Box[]) {
  return a.length === b.length && a.every((box, i) => box.top === b[i].top && box.left === b[i].left && box.width === b[i].width && box.height === b[i].height)
}

function touches(a: Box, b: Box) {
  return (
    a.left <= b.left + b.width + MERGE_GAP &&
    b.left <= a.left + a.width + MERGE_GAP &&
    a.top <= b.top + b.height + MERGE_GAP &&
    b.top <= a.top + a.height + MERGE_GAP
  )
}

function union(a: Box, b: Box): Box {
  const left = Math.min(a.left, b.left)
  const top = Math.min(a.top, b.top)
  const right = Math.max(a.left + a.width, b.left + b.width)
  const bottom = Math.max(a.top + a.height, b.top + b.height)
  return { left, top, width: right - left, height: bottom - top }
}

function clampToViewport(box: Box): Box {
  const left = Math.max(EDGE_MARGIN, box.left)
  const top = Math.max(EDGE_MARGIN, box.top)
  const right = Math.min(window.innerWidth - EDGE_MARGIN, box.left + box.width)
  const bottom = Math.min(window.innerHeight - EDGE_MARGIN, box.top + box.height)
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

function mergeSpots(boxes: Box[]): Box[] {
  let spots = boxes.map((box) => ({ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }))
  let merged = true
  while (merged) {
    merged = false
    outer: for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        if (touches(spots[i], spots[j])) {
          const joined = union(spots[i], spots[j])
          spots = [...spots.filter((_, k) => k !== i && k !== j), joined]
          merged = true
          break outer
        }
      }
    }
  }
  return spots.map(clampToViewport).filter((box) => box.width > 0 && box.height > 0)
}

function centerOf(el: Element): Point {
  const rect = el.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

function computeHint(step: TourStep, view: StepView, ctx: TourContext): Hint | null {
  if (!step.hint || view.hideHint) return null
  if (step.hint === 'click') {
    const el = view.targets[0] ? document.querySelector(view.targets[0]) : null
    return el ? { kind: 'click', from: centerOf(el) } : null
  }
  if (step.hint === 'drag') {
    const source = view.from ? document.querySelector(view.from) : null
    const canvas = document.querySelector('.ed-canvas')
    if (!source || !canvas) return null
    const rect = canvas.getBoundingClientRect()
    return { kind: 'drag', from: centerOf(source), to: { x: rect.left + rect.width * 0.55, y: rect.top + rect.height * 0.5 } }
  }
  const pair = missingConnections(ctx.spec)[0]
  if (!pair) return null
  const from = document.querySelector(`.react-flow__node[data-id="${pair[0]}"] .react-flow__handle.source`)
  const to = document.querySelector(`.react-flow__node[data-id="${pair[1]}"] .react-flow__handle.target`)
  return from && to ? { kind: 'connect', from: centerOf(from), to: centerOf(to) } : null
}

function revealNodeItem(selector: string | undefined, scrolled: MutableRefObject<string | null>) {
  if (!selector) return
  const el = document.querySelector(selector)
  if (!el) {
    document.querySelector<HTMLButtonElement>('.pal-clear')?.click()
    document.querySelector<HTMLButtonElement>('.pal-toggle[aria-expanded="false"]')?.click()
    return
  }
  if (scrolled.current === selector) return
  scrolled.current = selector
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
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

function placePopover(boxes: Box[], modalOpen: boolean, height: number): { left: number; top: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(POPOVER_W, vw - 24)
  const clampTop = (top: number) => Math.min(Math.max(12, top), Math.max(12, vh - height - 12))
  const clampLeft = (left: number) => Math.min(Math.max(12, left), Math.max(12, vw - width - 12))
  if (boxes.length === 0) return { left: clampLeft((vw - width) / 2), top: clampTop((vh - height) / 2) }
  if (modalOpen) return { left: clampLeft(vw - width - 20), top: clampTop(vh - height - 20) }

  const [box] = boxes
  const big = boxes.length > 1 || box.width * box.height > vw * vh * 0.35
  if (big) return { left: clampLeft(vw - width - 16), top: 68 }

  const centerY = box.top + box.height / 2 - height / 2
  const centerX = box.left + box.width / 2 - width / 2

  if (box.left + box.width + GAP + width <= vw) return { left: box.left + box.width + GAP, top: clampTop(centerY) }
  if (box.left - GAP - width >= 0) return { left: box.left - GAP - width, top: clampTop(centerY) }
  if (box.top + box.height + GAP + height <= vh) return { left: clampLeft(centerX), top: box.top + box.height + GAP }
  if (box.top - GAP - height >= 0) return { left: clampLeft(centerX), top: box.top - GAP - height }
  return { left: clampLeft(vw - width - 16), top: 68 }
}

function useSmoothSpots(target: Box[]): Box[] {
  const [shown, setShown] = useState<Box[]>(target)
  const targetRef = useRef(target)
  const shownRef = useRef(shown)
  targetRef.current = target

  useEffect(() => {
    let frame = 0
    const ease = (from: number, to: number) => (Math.abs(to - from) < 0.5 ? to : from + (to - from) * 0.28)
    function tick() {
      const goal = targetRef.current
      const current = shownRef.current
      const next =
        goal.length !== current.length
          ? goal
          : current.map((box, i) => ({
              top: ease(box.top, goal[i].top),
              left: ease(box.left, goal[i].left),
              width: ease(box.width, goal[i].width),
              height: ease(box.height, goal[i].height),
            }))
      if (!sameBoxes(next, current)) {
        shownRef.current = next
        setShown(next)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return shown
}

function at(point: Point): CSSProperties {
  return { left: point.x, top: point.y }
}

function Cursor() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d="M5 3l14 8-6.2 1.6L9.6 19 5 3z" fill="#fff" stroke="#16231c" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

function FastForwardIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <path d="M4 5.5v13a.8.8 0 0 0 1.3.6l8-6.5a.8.8 0 0 0 0-1.2l-8-6.5A.8.8 0 0 0 4 5.5Zm9 0v13a.8.8 0 0 0 1.3.6l8-6.5a.8.8 0 0 0 0-1.2l-8-6.5A.8.8 0 0 0 13 5.5Z" />
    </svg>
  )
}

function HintLayer({ hint, once = false }: { hint: Hint; once?: boolean }) {
  const mode = once ? ' once' : ''
  if (hint.kind === 'click') {
    return (
      <>
        <span className={`tour-ripple${mode}`} style={at(hint.from)} />
        <span className={`tour-ripple late${mode}`} style={at(hint.from)} />
        <span className={`tour-cursor tap${mode}`} style={at(hint.from)}>
          <Cursor />
        </span>
      </>
    )
  }
  const travel = { ...at(hint.from), '--dx': `${hint.to.x - hint.from.x}px`, '--dy': `${hint.to.y - hint.from.y}px` } as CSSProperties
  return (
    <>
      <svg className="tour-trail" aria-hidden="true">
        <defs>
          <marker id={ARROW_ID} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" className="tour-trail-head" />
          </marker>
        </defs>
        <line x1={hint.from.x} y1={hint.from.y} x2={hint.to.x} y2={hint.to.y} markerEnd={`url(#${ARROW_ID})`} />
      </svg>
      <span className={`tour-ripple${mode}`} style={at(hint.from)} />
      {hint.kind === 'connect' ? <span className={`tour-ripple late${mode}`} style={at(hint.to)} /> : <span className={`tour-drop${mode}`} style={at(hint.to)} />}
      <span className={`tour-cursor travel${mode}`} style={travel}>
        <Cursor />
      </span>
    </>
  )
}

export function TourOverlay({ step, index, ctx, onGoTo, onStop, onAssist }: TourOverlayProps) {
  const [boxes, setBoxes] = useState<Box[]>([])
  const [hint, setHint] = useState<Hint | null>(null)
  const [demo, setDemo] = useState<Hint | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [eventDone, setEventDone] = useState(false)
  const [paused, setPaused] = useState(false)
  const [shift, setShift] = useState({ x: 0, y: 0 })
  const [popHeight, setPopHeight] = useState(POPOVER_H)
  const popRef = useRef<HTMLDivElement>(null)
  const ctxRef = useRef(ctx)
  const onAssistRef = useRef(onAssist)
  const demoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrolledRef = useRef<string | null>(null)
  const baselineRef = useRef<{ id: string; done: boolean } | null>(null)
  const viewRef = useRef<StepView>({ title: '', body: '', targets: [] })
  ctxRef.current = ctx
  onAssistRef.current = onAssist

  if (baselineRef.current?.id !== step.id) {
    baselineRef.current = { id: step.id, done: step.isDone ? step.isDone(ctx) : false }
  }
  const completed = (step.isDone ? step.isDone(ctx) : false) || eventDone
  const fresh = !baselineRef.current.done || eventDone
  const baseView = stepView(step, ctx)
  const view: StepView = completed
    ? { ...baseView, hideHint: true, targets: step.focusAfter ? [step.focusAfter] : baseView.targets }
    : baseView
  viewRef.current = view
  const total = TOUR_STEPS.length
  const isLast = index === total - 1
  const targets = targetsOf(step)
  const position = BODY_STEPS.indexOf(step) + 1
  const label = step.bookend ? (index === 0 ? 'Welcome' : 'All set') : `Step ${position} of ${BODY_STEPS.length}`
  const progress = step.bookend ? (index === 0 ? 0 : 100) : (position / BODY_STEPS.length) * 100

  useEffect(() => {
    document.body.classList.add('tour-active')
    return () => document.body.classList.remove('tour-active')
  }, [])

  useEffect(() => () => {
    if (demoTimerRef.current) clearTimeout(demoTimerRef.current)
  }, [])

  useEffect(() => {
    if (demoTimerRef.current) {
      clearTimeout(demoTimerRef.current)
      demoTimerRef.current = null
    }
    setDemo(null)
    setShift({ x: 0, y: 0 })
    setEventDone(false)
    setPaused(false)
    scrolledRef.current = null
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
    function measure(full: boolean) {
      const currentView = viewRef.current
      if (full && step.id === 'nodes') revealNodeItem(currentView.from, scrolledRef)
      const next = currentView.targets
        .map((selector) => document.querySelector(selector))
        .filter((el): el is Element => Boolean(el))
        .map((el) => toBox(el.getBoundingClientRect()))
        .filter((box) => box.width > 0 && box.height > 0)
      setBoxes((prev) => (sameBoxes(prev, next) ? prev : next))
      if (!full) return
      const nextHint = computeHint(step, currentView, ctxRef.current)
      setHint((prev) => (JSON.stringify(prev) === JSON.stringify(nextHint) ? prev : nextHint))
      setModalOpen(Boolean(document.querySelector('[role="dialog"][aria-modal="true"]')))
    }
    let frame = 0
    let count = 0
    function loop() {
      measure(count % 6 === 0)
      count += 1
      frame = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(frame)
  }, [step])

  useEffect(() => {
    const el = popRef.current
    if (!el) return
    setPopHeight(el.offsetHeight)
    const observer = new ResizeObserver(() => setPopHeight(el.offsetHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [paused])

  useEffect(() => {
    if (!step.advanceOnClick || targets.length === 0) return
    const selector = targets[0]
    function onClick(event: MouseEvent) {
      const target = event.target as Element | null
      if (target?.closest(selector)) setTimeout(() => setEventDone(true), 150)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [step])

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

  const centered = view.targets.length === 0
  const waiting = !centered && boxes.length === 0
  const manual = !step.isDone && !step.advanceOnClick && !step.doneEvent
  const spots = useSmoothSpots(mergeSpots(boxes))
  const pos = placePopover(centered ? [] : boxes, modalOpen, popHeight)
  const popStyle = { left: pos.left, top: pos.top, translate: `${shift.x}px ${shift.y}px` } as CSSProperties

  function runAssist() {
    if (demo) return
    if (!hint || modalOpen) {
      onAssistRef.current(step)
      return
    }
    setDemo(hint)
    demoTimerRef.current = setTimeout(() => {
      demoTimerRef.current = null
      setDemo(null)
      onAssistRef.current(step)
    }, DEMO_MS)
  }

  function renderAction() {
    if (completed) {
      return (
        <Button type="button" size="sm" variant="primary" onClick={() => onGoTo(index + 1)}>
          Continue
        </Button>
      )
    }
    if (manual) {
      return (
        <Button type="button" size="sm" variant="primary" onClick={() => (isLast ? onGoTo(total) : onGoTo(index + 1))}>
          {isLast ? 'Finish' : index === 0 ? 'Start' : 'Next'}
        </Button>
      )
    }
    if (step.assist) {
      return (
        <button type="button" className="tour-assist" disabled={Boolean(demo)} onClick={runAssist}>
          <FastForwardIcon /> Do it for me
        </button>
      )
    }
    return (
      <button type="button" className="tour-back" onClick={() => onGoTo(index + 1)}>
        Next
      </button>
    )
  }

  if (paused) {
    return createPortal(
      <div className="tour-layer">
        <button type="button" className="tour-pill" onClick={() => setPaused(false)}>
          Tour paused · Resume
        </button>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div className="tour-layer" aria-live="polite">
      {centered && <div className="tour-dim" />}
      {!centered && spots.length > 0 && !modalOpen && (
        <>
          <svg className="tour-mask" aria-hidden="true">
            <defs>
              <mask id={MASK_ID}>
                <rect width="100%" height="100%" fill="white" />
                {spots.map((spot, i) => (
                  <rect key={i} x={spot.left} y={spot.top} width={spot.width} height={spot.height} rx="12" fill="black" />
                ))}
              </mask>
            </defs>
            <rect width="100%" height="100%" className="tour-mask-fill" mask={`url(#${MASK_ID})`} />
          </svg>
          {spots.map((spot, i) => (
            <div key={i} className="tour-spot" style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />
          ))}
        </>
      )}

      {!modalOpen && (demo ? <HintLayer key="demo" hint={demo} once /> : hint ? <HintLayer hint={hint} /> : null)}

      <div ref={popRef} className="tour-pop" style={popStyle} role="dialog" aria-label="Guided tour">
        <div className="tour-top" onPointerDown={startDrag} title="Drag to move">
          <span className="tour-count">{label}</span>
          <span className="tour-tools">
            <button type="button" className="tour-x" onClick={() => setPaused(true)}>
              Pause
            </button>
            <button type="button" className="tour-x" onClick={onStop}>
              Skip tour
            </button>
          </span>
        </div>
        <div className="tour-progress">
          <i style={{ width: `${progress}%` }} />
        </div>
        <h4>{view.title}</h4>
        <p>{renderRich(view.body)}</p>
        {waiting && <p className="tour-note">Waiting for this part of the screen to appear…</p>}

        {step.action === 'download-sample' && !completed && (
          <div className="tour-actions">
            <Button type="button" variant="outline" size="sm" onClick={downloadSample}>
              Download sample_products.csv
            </Button>
          </div>
        )}

        {completed && (
          <div className="tour-outcome">
            <CheckIcon className="w-4 h-4" />
            <span>{fresh ? renderRich(step.outcome ?? 'Done.') : 'You already have this, nothing to do here.'}</span>
          </div>
        )}

        {completed && fresh && step.autoMs && (
          <div className="tour-auto">
            <i key={step.id} style={{ animationDuration: `${step.autoMs}ms` }} onAnimationEnd={() => onGoTo(index + 1)} />
          </div>
        )}

        <div className="tour-foot">
          <button type="button" className="tour-back" disabled={index === 0} onClick={() => onGoTo(index - 1)}>
            Back
          </button>
          {renderAction()}
        </div>
      </div>
    </div>,
    document.body,
  )
}
