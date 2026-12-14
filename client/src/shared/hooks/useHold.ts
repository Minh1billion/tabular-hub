import { useEffect, useState } from 'react'

export function useHold(active: boolean, holdMs = 600): boolean {
  const [held, setHeld] = useState(active)

  useEffect(() => {
    if (active) {
      setHeld(true)
      return
    }
    const timeout = setTimeout(() => setHeld(false), holdMs)
    return () => clearTimeout(timeout)
  }, [active, holdMs])

  return active || held
}
