import { useCallback, useState } from 'react'
import { TOUR_STEPS } from './steps'

const STORAGE_KEY = 'tour.v1'

type Status = 'active' | 'finished' | 'dismissed'
interface Stored {
  status: Status
  step: number
}

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Stored) : null
  } catch {
    return null
  }
}

function write(value: Stored) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
    return
  }
}

export function useTour() {
  const [state, setState] = useState<Stored | null>(read)

  const update = useCallback((next: Stored) => {
    write(next)
    setState(next)
  }, [])

  const start = useCallback(() => update({ status: 'active', step: 0 }), [update])
  const stop = useCallback(() => update({ status: 'dismissed', step: state?.step ?? 0 }), [update, state])
  const goTo = useCallback(
    (index: number) => {
      if (index >= TOUR_STEPS.length) update({ status: 'finished', step: 0 })
      else update({ status: 'active', step: Math.max(0, index) })
    },
    [update],
  )

  return {
    active: state?.status === 'active',
    isNew: state === null,
    stepIndex: state?.step ?? 0,
    start,
    stop,
    goTo,
  }
}
