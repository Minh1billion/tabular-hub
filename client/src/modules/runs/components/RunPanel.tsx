import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/shared/components/ui/Button'
import { useLocale } from '@/shared/hooks/useLocale'
import { ApiError } from '@/shared/lib/api-client'
import { useRunEvents } from '../hooks-events'
import { NodeRunStatus, computeNodeProgress } from '../lib/progress'
import { TERMINAL_RUN_EVENTS } from '../types'
import { resourcesQueryKey } from '@/modules/resources/hooks'
import { workspacesQueryKey } from '@/modules/workspace/hooks'
import { useCancelRun, useRun } from '../hooks'
import { QueuePosition } from './QueuePosition'
import { RunBadge } from './RunBadge'
import { RunEventTimeline } from './RunEventTimeline'

interface RunPanelProps {
  workspaceId: string
  runId: string
  initialStatus: string
  onNodeStates?: (states: Record<string, NodeRunStatus>) => void
}

function isTerminal(status: string | undefined) {
  return Boolean(status) && TERMINAL_RUN_EVENTS.includes(status as (typeof TERMINAL_RUN_EVENTS)[number])
}

export function RunPanel({ workspaceId, runId, initialStatus, onNodeStates }: RunPanelProps) {
  const { t } = useLocale()
  const [status, setStatus] = useState(initialStatus)
  const { events, latestEvent, refresh } = useRunEvents(workspaceId, runId)
  const { data: polledRun } = useRun(workspaceId, runId)
  const cancelRun = useCancelRun(workspaceId)
  const queryClient = useQueryClient()
  const refreshedForRef = useRef<string | null>(null)

  useEffect(() => {
    setStatus(initialStatus)
  }, [runId, initialStatus])

  useEffect(() => {
    if (latestEvent && isTerminal(latestEvent.event)) setStatus(latestEvent.event)
  }, [latestEvent])

  useEffect(() => {
    if (polledRun && polledRun.id === runId && isTerminal(polledRun.status)) setStatus(polledRun.status)
  }, [polledRun, runId])

  const finished = isTerminal(status)
  const hasTerminalEvent = Boolean(latestEvent && isTerminal(latestEvent.event))

  useEffect(() => {
    if (!finished || hasTerminalEvent || refreshedForRef.current === runId) return
    refreshedForRef.current = runId
    void refresh()
  }, [finished, hasTerminalEvent, runId, refresh])

  useEffect(() => {
    if (status !== 'completed') return
    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: resourcesQueryKey(workspaceId) })
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
    }
    refresh()
    const timers = [1000, 3000, 6000].map((delay) => setTimeout(refresh, delay))
    return () => timers.forEach(clearTimeout)
  }, [status, workspaceId, runId])

  const nodeStates = useMemo(
    () => Object.fromEntries(Object.entries(computeNodeProgress(events, finished)).map(([id, item]) => [id, item.status])),
    [events, finished],
  )

  useEffect(() => onNodeStates?.(nodeStates), [nodeStates, onNodeStates])
  useEffect(() => () => onNodeStates?.({}), [onNodeStates])

  const canCancel = status === 'queued' || status === 'running'

  return (
    <div className="rp">
      <div className="rp-head">
        <RunBadge status={status} />
        <QueuePosition run={polledRun?.id === runId ? polledRun : undefined} />
        <span className="font-mono text-[11px] text-muted">{runId.slice(0, 8)}</span>
        {canCancel && (
          <Button type="button" variant="danger" size="sm" loading={cancelRun.isPending} onClick={() => cancelRun.mutate(runId, { onSuccess: (run) => setStatus(run.status) })}>
            {t('Hủy lượt chạy', 'Cancel run')}
          </Button>
        )}
        {cancelRun.isError && (
          <span className="rp-err">
            {cancelRun.error instanceof ApiError && cancelRun.error.status === 409 ? t('Lượt chạy đã kết thúc, không thể hủy', 'Run already finished, cannot cancel') : cancelRun.error.message}
          </span>
        )}
      </div>

      <RunEventTimeline events={events} finished={finished} />
    </div>
  )
}
