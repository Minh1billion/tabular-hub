import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/shared/components/ui/Button'
import { PlayIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { DockState } from '@/modules/editor/components/DockState'
import { useRuns } from '../hooks'
import { NodeRunStatus } from '../lib/progress'
import { ACTIVE_STATUSES, KindBadge, RunDetail } from './RunDetail'
import { formatDuration, formatRelativeTime } from '../lib/format'

const PAGE_SIZE = 20

interface RunHistoryPanelProps {
  workspaceId: string
  readOnly?: boolean
  focusRunId?: string | null
  onNodeStates?: (states: Record<string, NodeRunStatus>) => void
}

export function RunHistoryPanel({ workspaceId, readOnly = false, focusRunId = null, onNodeStates }: RunHistoryPanelProps) {
  const { t, dateLocale } = useLocale()
  const [runId, setRunId] = useState<string | null>(focusRunId)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [failedOnly, setFailedOnly] = useState(false)
  const [, setTick] = useState(0)
  const autoPickedRef = useRef(Boolean(focusRunId))

  const { data: fetched, isLoading, isFetching } = useRuns(workspaceId, {
    limit,
    offset: 0,
    status: failedOnly ? 'failed' : undefined,
  })

  const runs = useMemo(() => {
    const items = [...(fetched ?? [])].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    const active = items.filter((run) => ACTIVE_STATUSES.includes(run.status))
    return [...active, ...items.filter((run) => !ACTIVE_STATUSES.includes(run.status))]
  }, [fetched])

  const hasActiveRun = runs.some((run) => ACTIVE_STATUSES.includes(run.status))
  const hasMore = (fetched?.length ?? 0) >= limit

  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), hasActiveRun ? 1000 : 15000)
    return () => window.clearInterval(timer)
  }, [hasActiveRun])

  useEffect(() => {
    if (!focusRunId) return
    autoPickedRef.current = true
    setFailedOnly(false)
    setRunId(focusRunId)
  }, [focusRunId])

  useEffect(() => {
    if (autoPickedRef.current || failedOnly || isLoading || runs.length === 0) return
    autoPickedRef.current = true
    setRunId(runs[0].id)
  }, [runs, failedOnly, isLoading])

  function changeFilter(next: boolean) {
    setFailedOnly(next)
    setLimit(PAGE_SIZE)
  }

  const empty = !isLoading && !failedOnly && !runId && runs.length === 0

  if (empty) {
    return (
      <DockState icon={<PlayIcon />} title={t('Chưa chạy lượt nào', 'No run yet')}>
        {t(
          <>
            Nhấn <b className="dock-hl">Chạy</b> để thực thi pipeline và theo dõi trực tiếp tại đây.
          </>,
          <>
            Press <b className="dock-hl">Run</b> to execute the pipeline and watch it live here.
          </>,
        )}
      </DockState>
    )
  }

  return (
    <div className="rh">
      <aside className="rh-side">
        <div className="rh-filters">
          <div className="segmented">
            <button type="button" className={cn(!failedOnly && 'on')} onClick={() => changeFilter(false)}>
              {t('Tất cả', 'All')}
            </button>
            <button type="button" className={cn(failedOnly && 'on')} onClick={() => changeFilter(true)}>
              {t('Lỗi', 'Failed')}
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="rn-skel">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton" />
            ))}
          </div>
        ) : runs.length === 0 ? (
          <div className="rn-empty">
            <span>{t('Không có lượt chạy nào bị lỗi.', 'No failed runs.')}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => changeFilter(false)}>
              {t('Xem tất cả', 'Show all')}
            </Button>
          </div>
        ) : (
          <div className="rn-list thin-scrollbar">
            {runs.map((run) => (
              <button key={run.id} type="button" className={cn('rn-item', run.id === runId && 'on')} onClick={() => setRunId(run.id)}>
                <span className="rn-dot" data-s={run.status} title={run.status} />
                <div className="info">
                  <span className="rn-line">
                    <b>{run.id.slice(0, 8)}</b>
                    <KindBadge kind={run.kind} />
                  </span>
                  <small title={new Date(run.created_at).toLocaleString(dateLocale)}>
                    {formatRelativeTime(run.created_at)} · {formatDuration(run)}
                  </small>
                </div>
              </button>
            ))}
            {hasMore && (
              <Button type="button" variant="outline" size="sm" className="rn-more-btn" loading={isFetching} onClick={() => setLimit((current) => current + PAGE_SIZE)}>
                {t('Tải thêm', 'Load more')}
              </Button>
            )}
          </div>
        )}
      </aside>

      <section className="rh-main thin-scrollbar">
        {runId ? (
          <RunDetail
            key={runId}
            workspaceId={workspaceId}
            runId={runId}
            readOnly={readOnly}
            live={runId === focusRunId}
            onBack={() => setRunId(null)}
            onNodeStates={onNodeStates}
          />
        ) : (
          <div className="rh-placeholder">{t('Chọn một lượt chạy để xem chi tiết tiến độ.', 'Select a run to see its progress.')}</div>
        )}
      </section>
    </div>
  )
}
