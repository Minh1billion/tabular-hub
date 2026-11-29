import { CSSProperties, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon } from '@/shared/components/ui/icons'
import { SAMPLE_CSV, TOUR_STEPS, TourContext, TourStep } from './steps'

const POPOVER_W = 340
const POPOVER_H = 230
const GAP = 16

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

function sameBox(a: Box | null, b: Box | null) {
  if (!a || !b) return a === b
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

function ensureOpen(step: TourStep) {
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

function placePopover(box: Box | null, modalOpen: boolean): CSSProperties {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (!box) return { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
  if (modalOpen) return { right: 20, bottom: 20 }

  const clampTop = (top: number) => Math.min(Math.max(12, top), vh - POPOVER_H - 12)
  const clampLeft = (left: number) => Math.min(Math.max(12, left), vw - POPOVER_W - 12)
  const centerY = box.top + box.height / 2 - POPOVER_H / 2
  const centerX = box.left + box.width / 2 - POPOVER_W / 2

  if (box.left + box.width + GAP + POPOVER_W <= vw) return { left: box.left + box.width + GAP, top: clampTop(centerY) }
  if (box.left - GAP - POPOVER_W >= 0) return { left: box.left - GAP - POPOVER_W, top: clampTop(centerY) }
  if (box.top + box.height + GAP + POPOVER_H <= vh) return { left: clampLeft(centerX), top: box.top + box.height + GAP }
  if (box.top - GAP - POPOVER_H >= 0) return { left: clampLeft(centerX), top: box.top - GAP - POPOVER_H }
  return { left: '50%', top: 76, transform: 'translateX(-50%)' }
}

export function TourOverlay({ step, index, ctx, onGoTo, onStop, onFill }: TourOverlayProps) {
  const [box, setBox] = useState<Box | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const done = step.isDone ? step.isDone(ctx) : false
  const total = TOUR_STEPS.length
  const isLast = index === total - 1

  useEffect(() => {
    const timer = setTimeout(() => ensureOpen(step), 60)
    return () => clearTimeout(timer)
  }, [step])

  useEffect(() => {
    function measure() {
      const el = step.target ? document.querySelector(step.target) : null
      const next = el ? toBox(el.getBoundingClientRect()) : null
      setBox((current) => (sameBox(current, next) ? current : next))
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
    if (!step.advanceOnClick || !step.target) return
    const selector = step.target
    function onClick(event: MouseEvent) {
      const target = event.target as Element | null
      if (target?.closest(selector)) setTimeout(() => onGoTo(index + 1), 200)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [step, index, onGoTo])

  const large = box ? box.width * box.height > window.innerWidth * window.innerHeight * 0.35 : false
  const centered = !step.target
  const waiting = Boolean(step.target) && !box
  const manual = !step.isDone && !step.advanceOnClick

  return createPortal(
    <div className="tour-layer" aria-live="polite">
      {centered && <div className="tour-dim" />}
      {box && !modalOpen && (
        <div
          className={large ? 'tour-spot ring' : 'tour-spot'}
          style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }}
        />
      )}

      <div className="tour-pop" style={placePopover(centered ? null : box, modalOpen)} role="dialog" aria-label="Guided tour">
        <div className="tour-top">
          <span className="tour-count">
            Step {index + 1} of {total}
          </span>
          <button type="button" className="tour-x" onClick={onStop}>
            Skip tour
          </button>
        </div>
        <h4>{step.title}</h4>
        <p>{step.body}</p>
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
