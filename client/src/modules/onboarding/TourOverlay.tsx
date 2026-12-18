import { CSSProperties, Fragment, MutableRefObject, PointerEvent as ReactPointerEvent, ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon, CopyIcon } from '@/shared/components/ui/icons'
import { HOTKEY_BLOCKED_EVENT, HOTKEY_LOCK_ATTR } from '@/shared/hooks/useHotkeys'
import { useLocale } from '@/shared/hooks/useLocale'
import { ChainItem, ChecklistItem, SAMPLE_CSV, StepView, TOUR_STEPS, TourContext, TourLock, TourRow, TourStep, chainItems, guideOf, locksOf, missingConnections, nodeChecklist, stepModalView, stepOutcome, stepView, targetsOf } from './steps'

const POPOVER_W = 340
const POPOVER_H = 190
const BODY_STEPS = TOUR_STEPS.filter((item) => !item.bookend)
const GAP = 16
const PAD = 6
const MERGE_GAP = 2
const EDGE_MARGIN = 3
const DEMO_MS = 950
const AVOID_GAP = 14
const PEEK = 56
const DRAG_MARGIN = 8
const OBSTACLES = '.ri, .modal'
const HEIGHT_CACHE = new Map<string, number>()
const CLICK_LOCKS: Partial<Record<TourLock, string>> = {
  run: '[data-tour="run-btn"]',
  'resource-delete': '[data-tour="resource-delete"]',
  'menu-delete': '.menu-pop button.destructive',
}
const SOFT_WARN_EXEMPT = '.tour-pop, .tour-pill, .menu-pop, .sel-menu, [role="dialog"], .fi, .react-flow'
const MASK_ID = 'tour-mask'
const ARROW_ID = 'tour-arrow'

interface TourOverlayProps {
  step: TourStep
  index: number
  ctx: TourContext
  onGoTo: (index: number) => void
  onStop: (cleanup: boolean) => void
  onAssist: (step: TourStep) => void
  onFinish: (cleanup: boolean) => void
  canClean: boolean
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

interface Point2 {
  left: number
  top: number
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

function intersects(a: Box, b: Box) {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
}

function currentTranslate(el: Element): Point {
  const [x, y] = getComputedStyle(el).translate.split(' ').map(Number.parseFloat)
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 }
}

function clampShift(next: Point, base: { left: number; top: number }, height: number): Point {
  const width = Math.min(POPOVER_W, window.innerWidth - 24)
  const maxX = window.innerWidth - width - DRAG_MARGIN - base.left
  const maxY = window.innerHeight - height - DRAG_MARGIN - base.top
  return {
    x: Math.max(DRAG_MARGIN - base.left, Math.min(maxX, next.x)),
    y: Math.max(DRAG_MARGIN - base.top, Math.min(maxY, next.y)),
  }
}

function findFreeOffset(rect: Box, blockers: Box[]): Point | null {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const minTop = Math.max(8, (document.querySelector('.ed-main')?.getBoundingClientRect().top ?? 0) + 6)
  const candidates: Point[] = blockers.flatMap((b) => [
    { x: b.left + b.width + AVOID_GAP - rect.left, y: 0 },
    { x: b.left - AVOID_GAP - rect.width - rect.left, y: 0 },
    { x: 0, y: b.top + b.height + AVOID_GAP - rect.top },
    { x: 0, y: b.top - AVOID_GAP - rect.height - rect.top },
  ])
  const moved = (offset: Point): Box => ({ left: rect.left + offset.x, top: rect.top + offset.y, width: rect.width, height: rect.height })
  const isFree = (offset: Point) => blockers.every((b) => !intersects(moved(offset), b))
  const onScreen = (offset: Point) => {
    const box = moved(offset)
    return box.left >= 8 && box.left + box.width <= vw - 8 && box.top >= minTop && box.top + box.height <= vh - 8
  }
  const peeking = (offset: Point) => {
    const box = moved(offset)
    return box.left >= PEEK - box.width && box.left <= vw - PEEK && box.top >= minTop && box.top <= vh - PEEK
  }
  const cost = (offset: Point) => Math.abs(offset.x) + Math.abs(offset.y)
  const free = candidates.filter(isFree).sort((a, b) => cost(a) - cost(b))
  return free.find(onScreen) ?? free.find(peeking) ?? null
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
    if (view.focusOption && document.querySelector(`.sel-menu [data-value="${view.focusOption}"]`)) return null
    const selector = view.focus ?? view.targets[0]
    const el = selector ? document.querySelector(selector) : null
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

function copyText(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  return new Promise<void>((resolve, reject) => {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    if (ok) resolve()
    else reject(new Error('copy failed'))
  })
}

function CopyChip({ text }: { text: string }) {
  const { t } = useLocale()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  async function copy() {
    try {
      await copyText(text)
    } catch {
      return
    }
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), 1400)
  }

  return (
    <span className="tk-type">
      <code>{text}</code>
      <button type="button" className={copied ? 'tk-copy done' : 'tk-copy'} title={copied ? t('Đã sao chép', 'Copied') : t('Sao chép', 'Copy')} aria-label={t(`Sao chép ${text}`, `Copy ${text}`)} onClick={copy}>
        {copied ? <CheckIcon /> : <CopyIcon />}
      </button>
    </span>
  )
}

function renderRich(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]{1,500}\*\*|`[^`]{1,500}`|\{[^}]{1,500}\}|\[[^\]]{1,500}\])/g)
    .filter(Boolean)
    .map((part, i) => {
      if (part.startsWith('**')) return <strong key={i} className="tk-ui">{part.slice(2, -2)}</strong>
      if (part.startsWith('`')) return <CopyChip key={i} text={part.slice(1, -1)} />
      if (part.startsWith('{')) return <span key={i} className="tk-pick">{part.slice(1, -1)}</span>
      if (part.startsWith('[')) {
        return (
          <span key={i} className="tk-col">
            <span className="tk-glyph" aria-hidden="true">▦</span>
            {part.slice(1, -1)}
          </span>
        )
      }
      return <Fragment key={i}>{part}</Fragment>
    })
}

function ensureOpen(step: TourStep) {
  if (step.closeInspectors) {
    document.querySelector<HTMLButtonElement>('[data-tour="dsp-close"]')?.click()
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

function inflate(box: Box, by: number): Box {
  return { top: box.top - by, left: box.left - by, width: box.width + by * 2, height: box.height + by * 2 }
}

function overlapArea(a: Box, b: Box) {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
  return w > 0 && h > 0 ? w * h : 0
}

function pointBox(point: Point, size: number): Box {
  return { left: point.x - size / 2, top: point.y - size / 2, width: size, height: size }
}

function hintBoxes(hint: Hint | null): Box[] {
  if (!hint) return []
  if (hint.kind === 'click') return [pointBox(hint.from, 72)]
  const dx = hint.to.x - hint.from.x
  const dy = hint.to.y - hint.from.y
  const parts = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 80))
  return Array.from({ length: parts + 1 }, (_, i) => pointBox({ x: hint.from.x + (dx * i) / parts, y: hint.from.y + (dy * i) / parts }, 56))
}

function isDock(box: Box) {
  const dock = document.querySelector('[data-tour="dock"]')
  if (!dock) return false
  const rect = dock.getBoundingClientRect()
  return Math.abs(rect.top - box.top) < 1 && Math.abs(rect.left - box.left) < 1 && Math.abs(rect.width - box.width) < 1 && Math.abs(rect.height - box.height) < 1
}

function isBig(box: Box) {
  return box.width * box.height > window.innerWidth * window.innerHeight * 0.35 && !isDock(box)
}

function placePopover(boxes: Box[], modalOpen: boolean, height: number, avoid: Box[], anchor: Box | null): Point2 {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(POPOVER_W, vw - 24)
  const clampTop = (top: number) => Math.min(Math.max(12, top), Math.max(12, vh - height - 12))
  const clampLeft = (left: number) => Math.min(Math.max(12, left), Math.max(12, vw - width - 12))
  const blockers = avoid.map((box) => inflate(box, AVOID_GAP))
  const rectOf = (spot: Point2): Box => ({ left: spot.left, top: spot.top, width, height })
  const cost = (spot: Point2) => blockers.reduce((sum, blocker) => sum + overlapArea(rectOf(spot), blocker), 0)
  const pick = (spots: Point2[]) => spots.find((spot) => cost(spot) === 0) ?? spots.reduce((best, spot) => (cost(spot) < cost(best) ? spot : best), spots[0])
  const corners: Point2[] = [
    { left: clampLeft(vw - width - 16), top: 68 },
    { left: clampLeft(16), top: 68 },
    { left: clampLeft(vw - width - 16), top: clampTop(vh - height - 16) },
    { left: clampLeft(16), top: clampTop(vh - height - 16) },
  ]
  const center: Point2 = { left: clampLeft((vw - width) / 2), top: clampTop((vh - height) / 2) }
  if (boxes.length === 0) return pick([center, ...corners])

  const around = (box: Box): Point2[] => {
    const offsets = [0, 1, -1, 2, -2, 3, -3].map((n) => n * 36)
    const centerY = box.top + box.height / 2 - height / 2
    const centerX = box.left + box.width / 2 - width / 2
    const right = box.left + box.width + GAP
    const left = box.left - GAP - width
    const below = box.top + box.height + GAP
    const above = box.top - GAP - height
    const spots: Point2[] = []
    if (right + width <= vw) offsets.forEach((o) => spots.push({ left: right, top: clampTop(centerY + o) }))
    if (left >= 0) offsets.forEach((o) => spots.push({ left, top: clampTop(centerY + o) }))
    if (below + height <= vh) offsets.forEach((o) => spots.push({ left: clampLeft(centerX + o), top: below }))
    if (above >= 0) offsets.forEach((o) => spots.push({ left: clampLeft(centerX + o), top: above }))
    return spots
  }

  if (modalOpen) return pick([...around(boxes[0]), ...corners])

  if (anchor) {
    const reach = inflate(anchor, AVOID_GAP * 2)
    const cluster = avoid.filter((box) => intersects(box, reach)).reduce((acc, box) => union(acc, box), anchor)
    const others = boxes.filter((box) => !isBig(box) && box !== anchor)
    return pick([...around(cluster), ...others.flatMap(around), ...corners])
  }

  const region = clampToViewport(boxes[0])
  const inset: Point2[] = [
    { left: clampLeft(region.left + 16), top: clampTop(region.top + 16) },
    { left: clampLeft(region.left + region.width - width - 16), top: clampTop(region.top + 16) },
    { left: clampLeft(region.left + 16), top: clampTop(region.top + region.height - height - 16) },
    { left: clampLeft(region.left + region.width - width - 16), top: clampTop(region.top + region.height - height - 16) },
  ]
  return pick([...inset, ...corners])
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

function Rows({ rows }: { rows: TourRow[] }) {
  return (
    <dl className="tour-rows">
      {rows.map((row) => (
        <div key={`${row.label}-${row.value}`}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Checklist({ items }: { items: ChecklistItem[] }) {
  return (
    <ul className="tour-checks">
      {items.map((item) => (
        <li key={item.type} className={item.placed ? 'done' : item.current ? 'now' : undefined}>
          <span className="tour-tick">{item.placed && <CheckIcon className="w-3 h-3" />}</span>
          {item.label}
        </li>
      ))}
    </ul>
  )
}

function Chain({ items }: { items: ChainItem[] }) {
  return (
    <div className="tour-chain">
      {items.map((item, i) => (
        <Fragment key={i}>
          <span className="tour-chip">{item.label}</span>
          {i < items.length - 1 && (
            <i className={item.linked ? 'tour-link on' : 'tour-link'} aria-hidden="true">
              →
            </i>
          )}
        </Fragment>
      ))}
    </div>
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

export function TourOverlay({ step, index, ctx, onGoTo, onStop, onAssist, onFinish, canClean }: TourOverlayProps) {
  const { t } = useLocale()
  const [boxes, setBoxes] = useState<Box[]>([])
  const [focusBoxes, setFocusBoxes] = useState<Box[]>([])
  const [, setGuideKey] = useState('')
  const [hint, setHint] = useState<Hint | null>(null)
  const [demo, setDemo] = useState<Hint | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [eventDone, setEventDone] = useState(false)
  const [paused, setPaused] = useState(false)
  const [skipping, setSkipping] = useState(false)
  const [shift, setShift] = useState({ x: 0, y: 0 })
  const [inspectorBox, setInspectorBox] = useState<Box | null>(null)
  const [popHeight, setPopHeight] = useState(() => HEIGHT_CACHE.get(step.id) ?? POPOVER_H)
  const [blocked, setBlocked] = useState<{ text: string; n: number } | null>(null)
  const blockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const boxesRef = useRef<Box[]>([])
  const completedRef = useRef(false)
  const stepIdRef = useRef(step.id)
  const popRef = useRef<HTMLDivElement>(null)
  const placeRef = useRef({ left: 0, top: 0, height: POPOVER_H })
  const ctxRef = useRef(ctx)
  const onAssistRef = useRef(onAssist)
  const demoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrolledRef = useRef<string | null>(null)
  const focusScrolledRef = useRef<string | null>(null)
  const baselineRef = useRef<{ id: string; done: boolean } | null>(null)
  const viewRef = useRef<StepView>({ title: '', body: '', targets: [] })
  ctxRef.current = ctx
  onAssistRef.current = onAssist
  stepIdRef.current = step.id

  const lockText: Record<string, string> = {
    remove: t('Chưa cần xóa ở bước này, hãy làm theo hướng dẫn.', 'No need to delete anything at this step. Follow the guide.'),
    undo: t('Tạm khóa hoàn tác trong lúc hướng dẫn để không lệch bước.', 'Undo is paused during the tour so the steps stay in sync.'),
    redo: t('Tạm khóa làm lại trong lúc hướng dẫn để không lệch bước.', 'Redo is paused during the tour so the steps stay in sync.'),
    paste: t('Tạm khóa dán node trong lúc hướng dẫn.', 'Pasting nodes is paused during the tour.'),
    duplicate: t('Tạm khóa nhân bản node trong lúc hướng dẫn.', 'Duplicating nodes is paused during the tour.'),
    run: t('Chưa tới bước chạy, hãy hoàn thành các bước trước.', 'Not at the run step yet. Finish the earlier steps first.'),
    'resource-delete': t('Đừng xóa dataset trong lúc hướng dẫn, các bước sau đang dùng nó.', 'Do not delete datasets during the tour. Later steps rely on them.'),
    'menu-delete': t('Chưa cần xóa ở bước này, hãy làm theo hướng dẫn.', 'No need to delete anything at this step. Follow the guide.'),
    outside: t('Hãy hoàn thành bước hiện tại trước nhé.', 'Please finish the current step first.'),
  }
  const lockTextRef = useRef(lockText)
  lockTextRef.current = lockText

  function notify(text: string) {
    setBlocked((prev) => ({ text, n: (prev?.n ?? 0) + 1 }))
    if (blockTimerRef.current) clearTimeout(blockTimerRef.current)
    blockTimerRef.current = setTimeout(() => setBlocked(null), 2800)
  }
  const notifyRef = useRef(notify)
  notifyRef.current = notify

  if (baselineRef.current?.id !== step.id) {
    baselineRef.current = { id: step.id, done: step.isDone ? step.isDone(ctx) : false }
  }
  const completed = (step.isDone ? step.isDone(ctx) : false) || eventDone
  completedRef.current = completed
  const fresh = !baselineRef.current.done || eventDone
  const stepBase = stepView(step, ctx)
  const modalCopy = stepModalView(step)
  const outcomeCopy = stepOutcome(step)
  const baseView: StepView = modalOpen && modalCopy ? { ...stepBase, body: modalCopy.body, rows: modalCopy.rows, layout: undefined } : stepBase
  const view: StepView = completed
    ? { ...baseView, hideHint: true, focus: undefined, focusOption: undefined, targets: step.focusAfter ? [step.focusAfter] : baseView.targets }
    : baseView
  viewRef.current = view
  boxesRef.current = [...boxes, ...focusBoxes]
  const quiet = completed && !step.focusAfter
  const total = TOUR_STEPS.length
  const isLast = index === total - 1
  const targets = targetsOf(step)
  const position = BODY_STEPS.indexOf(step) + 1
  const label = step.bookend ? (index === 0 ? t('Chào mừng', 'Welcome') : t('Hoàn tất', 'All set')) : t(`Bước ${position} / ${BODY_STEPS.length}`, `Step ${position} of ${BODY_STEPS.length}`)
  const progress = step.bookend ? (index === 0 ? 0 : 100) : (position / BODY_STEPS.length) * 100

  useEffect(() => {
    if (paused) return
    document.body.classList.add('tour-active')
    return () => document.body.classList.remove('tour-active')
  }, [paused])

  useEffect(() => () => {
    if (demoTimerRef.current) clearTimeout(demoTimerRef.current)
  }, [])

  useEffect(() => {
    if (demoTimerRef.current) {
      clearTimeout(demoTimerRef.current)
      demoTimerRef.current = null
    }
    setDemo(null)
    setBlocked(null)
    setPopHeight(HEIGHT_CACHE.get(step.id) ?? POPOVER_H)
    setShift({ x: 0, y: 0 })
    setEventDone(false)
    setPaused(false)
    setSkipping(false)
    scrolledRef.current = null
    focusScrolledRef.current = null
    setFocusBoxes([])
    if (!step.doneEvent) return
    const handler = () => setEventDone(true)
    window.addEventListener(step.doneEvent, handler)
    return () => window.removeEventListener(step.doneEvent as string, handler)
  }, [step])

  useEffect(() => {
    if (paused) return
    const applied = new Map<HTMLElement, string>()
    let pressed: Element | null = null
    const onDown = (event: PointerEvent) => {
      pressed = (event.target as Element | null)?.closest(OBSTACLES) ?? null
    }
    const onUp = () => {
      pressed = null
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)

    function clearAll() {
      applied.forEach((_, el) => {
        el.style.translate = ''
      })
      applied.clear()
    }

    function settle() {
      const targetEls = viewRef.current.targets.map((selector) => document.querySelector(selector)).filter((el): el is Element => Boolean(el))
      document.querySelectorAll<HTMLElement>(OBSTACLES).forEach((el) => {
        if (el === pressed || (step.inModal && el.matches('.modal'))) return
        const blockers = targetEls
          .filter((target) => target !== el && !el.contains(target) && !target.contains(el))
          .map((target) => toBox(target.getBoundingClientRect()))
          .filter((box) => box.width > 0 && box.height > 0 && box.width * box.height <= window.innerWidth * window.innerHeight * 0.35)
          .map((box) => ({ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }))
        const rect = toBox(el.getBoundingClientRect())
        const shift = currentTranslate(el)
        const natural = { ...rect, left: rect.left - shift.x, top: rect.top - shift.y }
        const offset = blockers.some((b) => intersects(natural, b)) ? findFreeOffset(natural, blockers) : null
        const value = offset ? `${offset.x}px ${offset.y}px` : ''
        if (applied.get(el) === value || (!applied.has(el) && !value)) return
        el.style.translate = value
        applied.set(el, value)
      })
    }

    let frame = 0
    let count = 0
    function loop() {
      if (count % 6 === 0) settle()
      count += 1
      frame = requestAnimationFrame(loop)
    }
    loop()
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onUp, true)
      clearAll()
    }
  }, [step, paused])

  useEffect(() => {
    const timer = setTimeout(() => ensureOpen(step), 60)
    return () => clearTimeout(timer)
  }, [step])

  useEffect(() => {
    function measure(full: boolean) {
      const currentView = viewRef.current
      if (full && step.id === 'nodes') revealNodeItem(currentView.from, scrolledRef)
      const modalEl = step.inModal ? document.querySelector('[role="dialog"][aria-modal="true"]') : null
      setModalOpen(Boolean(modalEl))
      const next = modalEl
        ? [toBox(modalEl.getBoundingClientRect())]
        : currentView.targets
            .map((selector) => document.querySelector(selector))
            .filter((el): el is Element => Boolean(el))
            .map((el) => toBox(el.getBoundingClientRect()))
            .filter((box) => box.width > 0 && box.height > 0)
      setBoxes((prev) => (sameBoxes(prev, next) ? prev : next))
      const focusEl = currentView.focus ? document.querySelector(currentView.focus) : null
      const focusNext = focusEl && !modalEl ? [toBox(focusEl.getBoundingClientRect())].filter((box) => box.width > 0 && box.height > 0) : []
      setFocusBoxes((prev) => (sameBoxes(prev, focusNext) ? prev : focusNext))
      if (focusEl && currentView.focus && focusScrolledRef.current !== currentView.focus) {
        focusScrolledRef.current = currentView.focus
        focusEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }
      const pick = currentView.focusOption ? document.querySelector(`.sel-menu [data-value="${currentView.focusOption}"]`) : null
      document.querySelectorAll('[data-tour-pick]').forEach((el) => {
        if (el !== pick) el.removeAttribute('data-tour-pick')
      })
      if (pick && !pick.hasAttribute('data-tour-pick')) pick.setAttribute('data-tour-pick', '')
      if (full && step.guideFocus) {
        const key = JSON.stringify(guideOf(step, ctxRef.current) ?? null)
        setGuideKey((prev) => (prev === key ? prev : key))
      }
      const inspectorEl = document.querySelector('.fi')
      const inspectorNext = inspectorEl ? toBox(inspectorEl.getBoundingClientRect()) : null
      setInspectorBox((prev) => ((prev && inspectorNext ? sameBoxes([prev], [inspectorNext]) : prev === inspectorNext) ? prev : inspectorNext))
      if (!full) return
      const nextHint = computeHint(step, currentView, ctxRef.current)
      setHint((prev) => (JSON.stringify(prev) === JSON.stringify(nextHint) ? prev : nextHint))
    }
    let frame = 0
    let count = 0
    function loop() {
      measure(count % 6 === 0)
      count += 1
      frame = requestAnimationFrame(loop)
    }
    loop()
    return () => {
      cancelAnimationFrame(frame)
      document.querySelectorAll('[data-tour-pick]').forEach((el) => el.removeAttribute('data-tour-pick'))
    }
  }, [step])

  useEffect(() => {
    const el = popRef.current
    if (!el) return
    const sync = () => {
      HEIGHT_CACHE.set(stepIdRef.current, el.offsetHeight)
      setPopHeight(el.offsetHeight)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [paused])

  useEffect(() => {
    if (!step.advanceOnClick || targets.length === 0) return
    const selector = targets[0]
    let timer: ReturnType<typeof setTimeout> | null = null
    function onClick(event: MouseEvent) {
      const target = event.target as Element | null
      if (target?.closest(selector)) timer = setTimeout(() => setEventDone(true), 150)
    }
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      if (timer) clearTimeout(timer)
    }
  }, [step])

  useEffect(() => {
    const rails = (): HTMLButtonElement[] => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tour^="rail-"]'))
    const isOn = (el: Element) => el.getAttribute('aria-pressed') === 'true'
    const railAtStart = rails().find(isOn)?.getAttribute('data-tour') ?? null
    const dockAtStart = document.querySelector('[data-tour^="dock-"].on')?.getAttribute('data-tour') ?? null
    const previewAtStart = Boolean(document.querySelector('[data-tour="dsp-close"]'))
    return () => {
      if (railAtStart) {
        const rail = rails().find((el) => el.getAttribute('data-tour') === railAtStart)
        if (rail && !isOn(rail)) rail.click()
      } else {
        rails().filter(isOn).forEach((el) => el.click())
      }
      if (dockAtStart) {
        const tab = document.querySelector<HTMLButtonElement>(`[data-tour="${dockAtStart}"]`)
        if (tab && !tab.classList.contains('on')) tab.click()
      }
      if (!previewAtStart) document.querySelector<HTMLButtonElement>('[data-tour="dsp-close"]')?.click()
    }
  }, [])

  useEffect(() => () => {
    if (blockTimerRef.current) clearTimeout(blockTimerRef.current)
  }, [])

  useEffect(() => {
    if (paused) return
    const locks = locksOf(step)
    document.body.dataset[HOTKEY_LOCK_ATTR] = locks.join(' ')
    const onBlocked = (event: Event) => {
      const lock = (event as CustomEvent<string>).detail
      notifyRef.current(lockTextRef.current[lock] ?? lockTextRef.current.outside)
    }
    const onClick = (event: MouseEvent) => {
      if (!event.isTrusted) return
      const el = event.target instanceof Element ? event.target : null
      if (!el) return
      for (const lock of locks) {
        const selector = CLICK_LOCKS[lock]
        if (selector && el.closest(selector)) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          notifyRef.current(lockTextRef.current[lock])
          return
        }
      }
      if (step.bookend || completedRef.current || el.closest(SOFT_WARN_EXEMPT)) return
      const targets = boxesRef.current
      if (targets.length === 0) return
      const inside = targets.some((box) => {
        const area = inflate(box, PAD)
        return event.clientX >= area.left && event.clientX <= area.left + area.width && event.clientY >= area.top && event.clientY <= area.top + area.height
      })
      if (!inside) notifyRef.current(lockTextRef.current.outside)
    }
    window.addEventListener(HOTKEY_BLOCKED_EVENT, onBlocked)
    document.addEventListener('click', onClick, true)
    return () => {
      delete document.body.dataset[HOTKEY_LOCK_ATTR]
      window.removeEventListener(HOTKEY_BLOCKED_EVENT, onBlocked)
      document.removeEventListener('click', onClick, true)
    }
  }, [step, paused])

  function startDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return
    event.preventDefault()
    const startX = event.clientX
    const startY = event.clientY
    const start = clampShift(shift, placeRef.current, placeRef.current.height)
    function onMove(move: PointerEvent) {
      setShift(clampShift({ x: start.x + move.clientX - startX, y: start.y + move.clientY - startY }, placeRef.current, placeRef.current.height))
    }
    function onEnd() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      window.removeEventListener('blur', onEnd)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    window.addEventListener('blur', onEnd)
  }

  const centered = view.targets.length === 0
  const waiting = !centered && boxes.length === 0
  const manual = !step.isDone && !step.advanceOnClick && !step.doneEvent
  const spots = useSmoothSpots(mergeSpots(boxes))
  const focusSpots = useSmoothSpots(mergeSpots(focusBoxes))
  const hintAreas = modalOpen ? [] : hintBoxes(demo ?? hint)
  const smallTargets = boxes.filter((box) => !isBig(box))
  const avoidAreas = modalOpen ? boxes.slice(0, 1) : [...smallTargets, ...focusBoxes, ...hintAreas, ...(inspectorBox ? [inspectorBox] : [])]
  const anchorBox = modalOpen ? null : focusBoxes[0] ?? smallTargets[0] ?? (hintAreas.length > 0 ? hintAreas.slice(1).reduce((acc, box) => union(acc, box), hintAreas[0]) : null)
  const pos = placePopover(centered && !modalOpen ? [] : boxes, modalOpen, popHeight, avoidAreas, anchorBox)
  placeRef.current = { left: pos.left, top: pos.top, height: popHeight }
  const shown = clampShift(shift, pos, popHeight)
  const popStyle = { left: pos.left, top: pos.top, translate: `${shown.x}px ${shown.y}px` } as CSSProperties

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
          {t('Tiếp tục', 'Continue')}
        </Button>
      )
    }
    if (isLast) {
      return (
        <div className="tour-finish">
          {canClean && (
            <Button type="button" size="sm" variant="outline" onClick={() => onFinish(false)}>
              {t('Giữ lại', 'Keep')}
            </Button>
          )}
          <Button type="button" size="sm" variant="primary" className="tour-cta" onClick={() => onFinish(canClean)}>
            {canClean ? t('Dọn dẹp', 'Clean up') : t('Hoàn thành', 'Finish')}
          </Button>
        </div>
      )
    }
    if (manual) {
      return (
        <Button type="button" size="sm" variant="primary" onClick={() => onGoTo(index + 1)}>
          {index === 0 ? t('Bắt đầu', 'Start') : t('Tiếp theo', 'Next')}
        </Button>
      )
    }
    if (step.assist) {
      return (
        <button type="button" className="tour-assist" disabled={Boolean(demo)} onClick={runAssist}>
          <FastForwardIcon /> {t('Làm giúp tôi', 'Do it for me')}
        </button>
      )
    }
    return (
      <button type="button" className="tour-back" onClick={() => onGoTo(index + 1)}>
        {t('Tiếp theo', 'Next')}
      </button>
    )
  }

  if (paused) {
    return createPortal(
      <div className="tour-layer">
        <button type="button" className="tour-pill" onClick={() => setPaused(false)}>
          {t('Đã tạm dừng hướng dẫn · Tiếp tục', 'Tour paused · Resume')}
        </button>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div className="tour-layer" aria-live="polite">
      {!quiet && centered && !modalOpen && <div className="tour-dim" />}
      {!quiet && (!centered || modalOpen) && spots.length > 0 && (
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
          {!modalOpen && spots.map((spot, i) => (
            <div key={i} className="tour-spot" style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />
          ))}
        </>
      )}

      {!modalOpen && focusSpots.map((spot, i) => (
        <div key={`focus-${i}`} className="tour-spot focus" style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />
      ))}

      {!modalOpen && (demo ? <HintLayer key="demo" hint={demo} once /> : hint ? <HintLayer hint={hint} /> : null)}

      <div ref={popRef} className="tour-pop" style={popStyle} role="dialog" aria-label={t('Hướng dẫn từng bước', 'Guided tour')}>
        <div className="tour-top" onPointerDown={startDrag} onDoubleClick={() => setShift({ x: 0, y: 0 })} title={t('Kéo để di chuyển, nhấp đúp để đặt lại', 'Drag to move, double-click to reset')}>
          <span className="tour-count">{label}</span>
          <span className="tour-tools">
            <button type="button" className="tour-x" onClick={() => setPaused(true)}>
              {t('Tạm dừng', 'Pause')}
            </button>
            <button type="button" className="tour-x" onClick={() => (canClean ? setSkipping(true) : onStop(false))}>
              {t('Bỏ qua', 'Skip tour')}
            </button>
          </span>
        </div>
        <div className="tour-progress">
          <i style={{ width: `${progress}%` }} />
        </div>
        {skipping ? (
          <>
            <h4>{t('Bỏ qua hướng dẫn?', 'Skip the tour?')}</h4>
            <p className="tour-tip">{t('Dọn dẹp sẽ xóa dataset mẫu và các node do hướng dẫn tạo ra. Chọn Giữ lại để tiếp tục dùng chúng.', 'Clean up removes the sample datasets and the nodes created by the tour. Choose Keep to continue working with them.')}</p>
            <div className="tour-foot">
              <button type="button" className="tour-back" onClick={() => setSkipping(false)}>
                {t('Quay lại', 'Back')}
              </button>
              <div className="tour-finish">
                <Button type="button" size="sm" variant="outline" onClick={() => onStop(false)}>
                  {t('Giữ lại', 'Keep')}
                </Button>
                <Button type="button" size="sm" variant="primary" className="tour-cta" onClick={() => onStop(true)}>
                  {t('Dọn dẹp', 'Clean up')}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
        <h4>{view.title}</h4>
        {!completed && view.body && <p>{renderRich(view.body)}</p>}
        {blocked && <p key={blocked.n} className="tour-warn tour-blocked" role="alert">{blocked.text}</p>}
        {!completed && view.guide && (
          <ol className="tour-guide">
            {view.guide.map((line, i) => (
              <li key={line} className={view.guideIndex === undefined ? undefined : i < view.guideIndex ? 'done' : i === view.guideIndex ? 'now' : undefined}>
                {renderRich(line)}
              </li>
            ))}
          </ol>
        )}
        {!completed && view.guideWarn && <p className="tour-warn">{renderRich(view.guideWarn)}</p>}
        {!completed && view.tip && <p className="tour-tip">{renderRich(view.tip)}</p>}
        {view.layout === 'checklist' && <Checklist items={nodeChecklist(ctx.spec)} />}
        {view.layout === 'chain' && <Chain items={chainItems(ctx.spec)} />}
        {view.rows && <Rows rows={view.rows} />}
        {isLast && canClean && (
          <p className="tour-tip">{t('Dọn dẹp sẽ xóa dataset mẫu và các node do hướng dẫn tạo ra. Chọn Giữ lại để tiếp tục dùng chúng.', 'Clean up removes the sample datasets and the nodes created by the tour. Choose Keep to continue working with them.')}</p>
        )}
        {isLast && (
          <p className="tour-guide-link">
            {t('Muốn tìm hiểu thêm? ', 'Want to learn more? ')}
            <a href="/guide" target="_blank" rel="noopener noreferrer">{t('Xem hướng dẫn sử dụng', 'Read the user guide')}</a>
          </p>
        )}
        {waiting && <p className="tour-note">{t('Đang đợi phần giao diện này xuất hiện…', 'Waiting for this part of the screen to appear…')}</p>}

        {step.action === 'download-sample' && !completed && (
          <div className="tour-actions">
            <Button type="button" variant="outline" size="sm" onClick={downloadSample}>
              {t('Tải file mẫu sample_products.csv', 'Download sample_products.csv')}
            </Button>
          </div>
        )}

        {completed && (
          <div className="tour-outcome">
            <CheckIcon className="w-4 h-4" />
            <span>{fresh ? (outcomeCopy ? renderRich(outcomeCopy) : t('Hoàn thành bước này.', 'Step complete.')) : t('Bạn đã hoàn thành bước này rồi, không cần thao tác thêm.', 'You already have this, nothing to do here.')}</span>
          </div>
        )}

        {completed && fresh && step.autoMs && (
          <div className="tour-auto">
            <i key={step.id} style={{ animationDuration: `${step.autoMs}ms` }} onAnimationEnd={() => onGoTo(index + 1)} />
          </div>
        )}

        <div className="tour-foot">
          <button type="button" className="tour-back" disabled={index === 0} onClick={() => onGoTo(index - 1)}>
            {t('Quay lại', 'Back')}
          </button>
          {renderAction()}
        </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
