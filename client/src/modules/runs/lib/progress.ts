import { RunStreamEvent, TERMINAL_RUN_EVENTS } from '../types'

export type NodeRunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'stopped'

export interface NodeProgressState {
  status: NodeRunStatus
  processed?: number
  total?: number
  order: number
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

export function computeNodeProgress(events: RunStreamEvent[], finished = false): Record<string, NodeProgressState> {
  const state: Record<string, NodeProgressState> = {}

  events.forEach((event, index) => {
    const nodeId = typeof event.node_id === 'string' ? event.node_id : undefined
    if (!nodeId) return
    const prev = state[nodeId]

    if (event.event === 'node_started') {
      state[nodeId] = { ...prev, status: 'running', order: index }
    } else if (event.event === 'node_progress') {
      state[nodeId] = {
        status: prev?.status === 'completed' ? 'completed' : 'running',
        processed: numberOf(event.rows_processed) ?? prev?.processed,
        total: numberOf(event.rows_total) ?? prev?.total,
        order: prev?.order ?? index,
      }
    } else if (event.event === 'node_completed') {
      const processed = numberOf(event.rows_processed) ?? prev?.processed
      state[nodeId] = { status: 'completed', processed, total: prev?.total ?? processed, order: index }
    } else if (event.event === 'failed' || event.event === 'node_failed') {
      state[nodeId] = { ...prev, status: 'failed', order: index }
    }
  })

  const ended = finished || events.some((event) => TERMINAL_RUN_EVENTS.includes(event.event as (typeof TERMINAL_RUN_EVENTS)[number]))
  if (ended) {
    for (const item of Object.values(state)) if (item.status === 'running') item.status = 'stopped'
  }

  return state
}

export function stackOrder(state: Record<string, NodeProgressState>) {
  const rank = (item: NodeProgressState) => (item.status === 'running' || item.status === 'failed' ? 0 : 1)
  return Object.entries(state).sort(([, a], [, b]) => rank(a) - rank(b) || b.order - a.order)
}
