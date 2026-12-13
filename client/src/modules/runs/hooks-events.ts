import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/shared/lib/api-client'
import { Run, RunStreamEvent, TERMINAL_RUN_EVENTS } from './types'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

function isTerminalEvent(name: string) {
  return TERMINAL_RUN_EVENTS.includes(name as (typeof TERMINAL_RUN_EVENTS)[number])
}

export function useRunEvents(workspaceId: string | undefined, runId: string | undefined) {
  const queryClient = useQueryClient()
  const [events, setEvents] = useState<RunStreamEvent[]>([])
  const sourceRef = useRef<EventSource | null>(null)
  const pendingRef = useRef<RunStreamEvent[]>([])
  const flushTimerRef = useRef<number | undefined>(undefined)

  const flush = useCallback(() => {
    window.clearTimeout(flushTimerRef.current)
    flushTimerRef.current = undefined
    const batch = pendingRef.current
    if (batch.length === 0) return
    pendingRef.current = []
    setEvents((prev) => [...prev, ...batch])
  }, [])

  const refresh = useCallback(async () => {
    if (!workspaceId || !runId) return
    sourceRef.current?.close()
    sourceRef.current = null
    const history = await apiClient
      .get<{ data: RunStreamEvent | null }[]>(`/workspaces/${workspaceId}/runs/${runId}/events/history`)
      .catch(() => null)
    if (!history) return
    pendingRef.current = []
    setEvents(history.map((item) => item.data).filter((item): item is RunStreamEvent => Boolean(item)))
  }, [workspaceId, runId])

  useEffect(() => {
    pendingRef.current = []
    window.clearTimeout(flushTimerRef.current)
    flushTimerRef.current = undefined
    setEvents([])
    if (!workspaceId || !runId) return

    let cancelled = false

    const eventsUrl = new URL(`${API_URL}/workspaces/${workspaceId}/runs/${runId}/events`)
    const source = new EventSource(eventsUrl.toString(), { withCredentials: true })
    sourceRef.current = source

    source.onmessage = (message) => {
      if (cancelled) return
      let parsed: RunStreamEvent
      try {
        parsed = JSON.parse(message.data) as RunStreamEvent
      } catch {
        return
      }
      pendingRef.current.push(parsed)
      if (parsed.event !== 'node_progress') flush()
      else if (flushTimerRef.current === undefined) flushTimerRef.current = window.setTimeout(flush, 250)
      if (isTerminalEvent(parsed.event)) {
        queryClient.setQueryData<Run>(['workspaces', workspaceId, 'runs', runId], (prev) =>
          prev ? { ...prev, status: parsed.event, updated_at: parsed.ts ?? prev.updated_at } : prev,
        )
        queryClient.invalidateQueries({ queryKey: ['workspaces', workspaceId, 'runs'] })
        source.close()
      } else {
        queryClient.setQueryData<Run>(['workspaces', workspaceId, 'runs', runId], (prev) =>
          prev && prev.status === 'queued' ? { ...prev, status: 'running' } : prev,
        )
      }
    }

    source.onerror = () => {
      source.close()
      if (cancelled) return
      queryClient.invalidateQueries({ queryKey: ['workspaces', workspaceId, 'runs', runId] })
      void refresh()
    }

    return () => {
      cancelled = true
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = undefined
      source.close()
      sourceRef.current = null
    }
  }, [workspaceId, runId, refresh, queryClient, flush])

  const latestEvent = events[events.length - 1]
  const isDone = latestEvent ? isTerminalEvent(latestEvent.event) : false

  return { events, latestEvent, isDone, refresh }
}
