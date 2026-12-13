import { useEffect, useMemo, useRef } from 'react'
import { GraphSpec } from '@/modules/editor/types'
import { useRunEvents } from './hooks-events'
import { EMPTY_OVERLAY, NodeRunInfo, RunOverlay, RunPhase, staleNodeIds } from './lib/overlay'
import { computeNodeProgress } from './lib/progress'
import { Run, TERMINAL_RUN_EVENTS } from './types'

function isTerminal(value: string | undefined) {
  return Boolean(value) && TERMINAL_RUN_EVENTS.includes(value as (typeof TERMINAL_RUN_EVENTS)[number])
}

export function useRunOverlay(
  workspaceId: string,
  runId: string | undefined,
  status: string | undefined,
  run: Run | undefined,
  baseline: GraphSpec | null,
  spec: GraphSpec | null,
): RunOverlay {
  const { events, refresh } = useRunEvents(workspaceId, runId)
  const terminalEvent = events.find((event) => isTerminal(event.event))?.event
  const finished = isTerminal(status) || Boolean(terminalEvent)
  const refreshedRef = useRef<string | null>(null)

  useEffect(() => {
    if (!runId || !isTerminal(status) || terminalEvent || refreshedRef.current === runId) return
    refreshedRef.current = runId
    void refresh()
  }, [runId, status, terminalEvent, refresh])

  const progress = useMemo(() => computeNodeProgress(events, finished), [events, finished])
  const stale = useMemo(() => (finished && baseline && spec ? staleNodeIds(baseline, spec) : null), [finished, baseline, spec])
  const planned = run && run.id === runId ? run.nodes : undefined

  return useMemo(() => {
    if (!runId) return EMPTY_OVERLAY
    const nodes: Record<string, NodeRunInfo> = {}
    for (const [id, item] of Object.entries(progress)) {
      nodes[id] = { status: item.status, processed: item.processed, total: item.total, stale: stale?.has(id) }
    }
    if (!finished) {
      for (const node of planned ?? []) if (!nodes[node.id]) nodes[node.id] = { status: 'pending' }
    }

    const effective = isTerminal(status) ? status : terminalEvent ?? status
    const phase: RunPhase =
      effective === 'completed'
        ? 'completed'
        : effective === 'failed'
          ? 'failed'
          : effective === 'cancelled'
            ? 'stopped'
            : effective === 'running' || effective === 'cancelling' || Object.keys(progress).length > 0
              ? 'running'
              : 'queued'
    const values = Object.values(nodes)
    return {
      nodes,
      summary: {
        phase,
        done: values.filter((item) => item.status === 'completed').length,
        total: Math.max(planned?.length ?? 0, values.length),
        stale: values.some((item) => item.stale),
      },
    }
  }, [runId, progress, stale, finished, planned, status, terminalEvent])
}
