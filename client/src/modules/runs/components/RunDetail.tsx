import { useEffect, useState } from 'react'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon, CloseIcon, CopyIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { ApiError } from '@/shared/lib/api-client'
import { useRunEvents } from '../hooks-events'
import { useCancelRun, useRun } from '../hooks'
import { QueuePosition } from './QueuePosition'
import { RunBadge } from './RunBadge'
import { RunEventTimeline } from './RunEventTimeline'
import { formatDuration, formatKind, formatRelativeTime } from '../lib/format'

export const ACTIVE_STATUSES = ['queued', 'running', 'cancelling', 'pending_upload']
const CANCELLABLE_STATUSES = ['queued', 'running', 'cancelling']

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
  onBack: () => void
}

export function RunDetail({ workspaceId, runId, readOnly = false, onBack }: RunDetailProps) {
  const { t, dateLocale } = useLocale()
  const { data: run, isLoading, isError, error } = useRun(workspaceId, runId)
  const { events } = useRunEvents(workspaceId, runId)
  const cancelRun = useCancelRun(workspaceId)
  const [copied, setCopied] = useState(false)
  const [, setTick] = useState(0)

  const isActive = Boolean(run && ACTIVE_STATUSES.includes(run.status))

  useEffect(() => {
    if (!isActive) return
    const timer = window.setInterval(() => setTick((t) => t + 1), 1000)
    return () => window.clearInterval(timer)
  }, [isActive])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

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
        <div className="skeleton" style={{ height: 110, marginBottom: 16 }} />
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
          <KindBadge kind={run.kind} />
          <code title={run.id}>{run.id.slice(0, 8)}</code>
          <RunBadge status={run.status} />
          <QueuePosition run={run} />
          <dl className="rn-meta">
            <div>
              <dt>{t('Thời điểm tạo', 'Created')}</dt>
              <dd title={new Date(run.created_at).toLocaleString(dateLocale)}>{formatRelativeTime(run.created_at)}</dd>
            </div>
            <div>
              <dt>{t('Thời lượng', 'Duration')}</dt>
              <dd>
                {formatDuration(run)}
                {isActive && <small>{t(' · đang xử lý', ' · in progress')}</small>}
              </dd>
            </div>
            <div>
              <dt>{t('Lần thử', 'Attempt')}</dt>
              <dd>#{run.attempt}</dd>
            </div>
            <div>
              <dt>{t('Tiến trình', 'Execution')}</dt>
              <dd title={run.execution_id ?? t('Không có', 'None')}>{run.execution_id ? `${run.execution_id.slice(0, 8)}…` : '—'}</dd>
            </div>
          </dl>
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

        {cancelRun.isError && (
          <div className="rn-cancel-err">
            {cancelRun.error instanceof ApiError && cancelRun.error.status === 409 ? t('Lượt chạy đã kết thúc và không thể hủy.', 'Run already finished and cannot be cancelled.') : cancelRun.error.message}
          </div>
        )}
      </div>
      <RunEventTimeline events={events} finished={Boolean(run && ['completed', 'failed', 'cancelled'].includes(run.status))} />
    </div>
  )
}
