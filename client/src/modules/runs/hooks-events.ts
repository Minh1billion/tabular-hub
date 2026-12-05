import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiClient, getAuthToken } from '@/shared/lib/api-client'
import { Run, RunStreamEvent, TERMINAL_RUN_EVENTS } from './types'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

function isTerminalEvent(name: string) {
  return TERMINAL_RUN_EVENTS.includes(name as (typeof TERMINAL_RUN_EVENTS)[number])
}

export function useRunEvents(workspaceId: string | undefined, runId: string | undefined) {
  const queryClient = useQueryClient()
  const [events, setEvents] = useState<RunStreamEvent[]>([])
  const sourceRef = useRef<EventSource | null>(null)

  const refresh = useCallback(async () => {
    if (!workspaceId || !runId) return
    sourceRef.current?.close()
    sourceRef.current = null
    const history = await apiClient
      .get<{ data: RunStreamEvent | null }[]>(`/workspaces/${workspaceId}/runs/${runId}/events/history`)
      .catch(() => null)
    if (!history) return
    setEvents(history.map((item) => item.data).filter((item): item is RunStreamEvent => Boolean(item)))
  }, [workspaceId, runId])

  useEffect(() => {
    setEvents([])
    if (!workspaceId || !runId) return

    let cancelled = false

    // The server replays every persisted event first and then streams live ones,
    // so the client no longer needs a separate history request (which raced with
    // the stream and lost events for fast runs).
    const token = getAuthToken()
    const eventsUrl = new URL(`${API_URL}/workspaces/${workspaceId}/runs/${runId}/events`)
    if (token) eventsUrl.searchParams.set('token', token)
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
      setEvents((prev) => [...prev, parsed])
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
      source.close()
      sourceRef.current = null
    }
  }, [workspaceId, runId, refresh, queryClient])

  const latestEvent = events[events.length - 1]
  const isDone = latestEvent ? isTerminalEvent(latestEvent.event) : false

  return { events, latestEvent, isDone, refresh }
}
