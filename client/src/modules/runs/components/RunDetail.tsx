import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon, CloseIcon, CopyIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { ApiError } from '@/shared/lib/api-client'
import { resourcesQueryKey } from '@/modules/resources/hooks'
import { workspacesQueryKey } from '@/modules/workspace/hooks'
import { useRunEvents } from '../hooks-events'
import { useCancelRun, useRun } from '../hooks'
import { NodeRunStatus, computeNodeProgress } from '../lib/progress'
import { TERMINAL_RUN_EVENTS } from '../types'
import { QueuePosition } from './QueuePosition'
import { RunBadge } from './RunBadge'
import { RunEventTimeline } from './RunEventTimeline'
import { formatDuration, formatKind } from '../lib/format'

export const ACTIVE_STATUSES = ['queued', 'running', 'cancelling', 'pending_upload']
const CANCELLABLE_STATUSES = ['queued', 'running', 'cancelling']

function isTerminal(status: string | undefined) {
  return Boolean(status) && TERMINAL_RUN_EVENTS.includes(status as (typeof TERMINAL_RUN_EVENTS)[number])
}

export function KindBadge({ kind }: { kind: string }) {
  return (
    <span className="rn-kind" data-k={(kind || 'pipeline').toLowerCase()}>
      {formatKind(kind)}
    </span>
  )
}

interface RunDetailProps {
  workspaceId: string
  runId: string
  readOnly?: boolean
  live?: boolean
  onBack: () => void
  onNodeStates?: (states: Record<string, NodeRunStatus>) => void
}

export function RunDetail({ workspaceId, runId, readOnly = false, live = false, onBack, onNodeStates }: RunDetailProps) {
  const { t, dateLocale } = useLocale()
  const queryClient = useQueryClient()
  const { data: run, isLoading, isError, error } = useRun(workspaceId, runId)
  const { events, latestEvent, refresh } = useRunEvents(workspaceId, runId)
  const cancelRun = useCancelRun(workspaceId)
  const [copied, setCopied] = useState(false)
  const [, setTick] = useState(0)
  const seenActiveRef = useRef(false)
  const refreshedForRef = useRef<string | null>(null)

  const status = run?.status
  const isActive = Boolean(status && ACTIVE_STATUSES.includes(status))
  const hasTerminalEvent = isTerminal(latestEvent?.event)
  const finished = isTerminal(status) || hasTerminalEvent

  useEffect(() => {
    if (isActive) seenActiveRef.current = true
  }, [isActive])

  useEffect(() => {
    if (!isActive) return
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 1000)
    return () => window.clearInterval(timer)
  }, [isActive])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (!isTerminal(status) || hasTerminalEvent || refreshedForRef.current === runId) return
    if (!live && !seenActiveRef.current) return
    refreshedForRef.current = runId
    void refresh()
  }, [status, hasTerminalEvent, runId, live, refresh])

  useEffect(() => {
    if (status !== 'completed') return
    if (!live && !seenActiveRef.current) return
    const invalidate = () => {
      queryClient.invalidateQueries({ queryKey: resourcesQueryKey(workspaceId) })
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
    }
    invalidate()
    const timers = [1000, 3000, 6000].map((delay) => setTimeout(invalidate, delay))
    return () => timers.forEach(clearTimeout)
  }, [status, live, workspaceId, runId, queryClient])

  const nodeStates = useMemo(
    () => Object.fromEntries(Object.entries(computeNodeProgress(events, finished)).map(([id, item]) => [id, item.status])) as Record<string, NodeRunStatus>,
    [events, finished],
  )

  useEffect(() => onNodeStates?.(nodeStates), [nodeStates, onNodeStates])
  useEffect(() => () => onNodeStates?.({}), [onNodeStates])

  async function handleCopyId() {
    if (!run?.id) return
    try {
      await navigator.clipboard.writeText(run.id)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  if (isLoading) {
    return (
      <div className="rn-detail">
        <div className="skeleton" style={{ height: 44, marginBottom: 12 }} />
        <div className="skeleton" style={{ height: 160 }} />
      </div>
    )
  }

  if (isError) {
    const notFound = error instanceof ApiError && error.status === 404
    return (
      <div className="rn-err">
        <p className="m-0">{notFound ? t('Không tìm thấy lượt chạy.', 'Run not found.') : error.message}</p>
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          {t('Quay lại danh sách', 'Back to list')}
        </Button>
      </div>
    )
  }

  if (!run) return null

  const canCancel = !readOnly && CANCELLABLE_STATUSES.includes(run.status)
  const isCancelling = cancelRun.isPending || run.status === 'cancelling'

  return (
    <div className="rn-detail" key={run.id}>
      <div className="rn-hero">
        <div className="rn-hero-top">
          <RunBadge status={run.status} />
          <QueuePosition run={run} />
          <code title={`${run.id} · ${new Date(run.created_at).toLocaleString(dateLocale)}`}>{run.id.slice(0, 8)}</code>
          <span className="rn-dur">{formatDuration(run)}</span>
          <div className="rn-actions">
            <Button type="button" variant="outline" size="sm" onClick={handleCopyId} title={t('Sao chép mã lượt chạy', 'Copy run ID')}>
              {copied ? <CheckIcon className="w-3.5 h-3.5" /> : <CopyIcon className="w-3.5 h-3.5" />}
              {copied ? t('Đã sao chép', 'Copied') : t('Sao chép ID', 'Copy ID')}
            </Button>
            {canCancel && (
              <Button type="button" variant="danger" size="sm" disabled={isCancelling} onClick={() => cancelRun.mutate(run.id)}>
                <CloseIcon className="w-3.5 h-3.5" />
                {isCancelling ? t('Đang hủy…', 'Cancelling…') : t('Hủy lượt chạy', 'Cancel run')}
              </Button>
            )}
          </div>
        </div>

        <details className="rn-more">
          <summary>{t('Chi tiết', 'Details')}</summary>
          <dl className="rn-meta">
            <div>
              <dt>{t('Lần thử', 'Attempt')}</dt>
              <dd>#{run.attempt}</dd>
            </div>
            <div>
              <dt>{t('Tiến trình', 'Execution')}</dt>
              <dd title={run.execution_id ?? t('Không có', 'None')}>{run.execution_id ?? '-'}</dd>
            </div>
          </dl>
        </details>

        {cancelRun.isError && (
          <div className="rn-cancel-err">
            {cancelRun.error instanceof ApiError && cancelRun.error.status === 409 ? t('Lượt chạy đã kết thúc và không thể hủy.', 'Run already finished and cannot be cancelled.') : cancelRun.error.message}
          </div>
        )}
      </div>
      <RunEventTimeline events={events} nodes={run?.nodes} finished={finished} />
    </div>
  )
}
