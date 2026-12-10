import { useEffect, useState } from 'react'
import { Button } from '@/shared/components/ui/Button'
import { Select, SelectOption } from '@/shared/components/ui/Select'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { useRuns } from '../hooks'
import { RunBadge } from './RunBadge'
import { ACTIVE_STATUSES, RunDetail } from './RunDetail'
import { formatDuration, formatKind, formatRelativeTime } from '../lib/format'

const LIMIT = 20

interface RunHistoryPanelProps {
  workspaceId: string
  readOnly?: boolean
  initialRunId?: string | null
}

export function RunHistoryPanel({ workspaceId, readOnly = false, initialRunId = null }: RunHistoryPanelProps) {
  const { t, dateLocale } = useLocale()
  const [runId, setRunId] = useState<string | null>(initialRunId)
  const [offset, setOffset] = useState(0)
  const [statusFilter, setStatusFilter] = useState('')
  const [kindFilter, setKindFilter] = useState('')
  const [, setTick] = useState(0)

  const quickStatusFilters = [
    { label: t('Tất cả', 'All'), value: '' },
    { label: t('Lỗi', 'Failed'), value: 'failed' },
    { label: t('Đang chạy', 'Running'), value: 'running' },
    { label: t('Xong', 'Done'), value: 'completed' },
  ] as const

  const kindOptions: SelectOption[] = [
    { value: '', label: t('Tất cả loại', 'All kinds') },
    { value: 'pipeline', label: 'Pipeline' },
    { value: 'import', label: t('Nhập dữ liệu', 'Import') },
    { value: 'export', label: t('Xuất dữ liệu', 'Export') },
  ]

  const {
    data: runs = [],
    isLoading,
    refetch,
  } = useRuns(workspaceId, {
    limit: LIMIT,
    offset,
    status: statusFilter || undefined,
    kind: kindFilter || undefined,
  })

  const hasActiveRun = runs.some((run) => ACTIVE_STATUSES.includes(run.status))
  const hasFilters = Boolean(statusFilter || kindFilter)
  const page = Math.floor(offset / LIMIT) + 1

  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), hasActiveRun ? 1000 : 15000)
    return () => window.clearInterval(timer)
  }, [hasActiveRun])

  function changeStatus(value: string) {
    setStatusFilter(value)
    setOffset(0)
  }

  function changeKind(value: string) {
    setKindFilter(value)
    setOffset(0)
  }

  function clearFilters() {
    setStatusFilter('')
    setKindFilter('')
    setOffset(0)
  }

  return (
    <div className={cn('rh', runId && 'has-run')}>
      <aside className="rh-side">
        <div className="rh-filters">
          <div className="segmented">
            {quickStatusFilters.map((chip) => (
              <button key={chip.value || 'all'} type="button" className={cn(statusFilter === chip.value && 'on')} onClick={() => changeStatus(statusFilter === chip.value && chip.value !== '' ? '' : chip.value)}>
                {chip.label}
              </button>
            ))}
          </div>
          <div className="rh-filter-row">
            <Select value={kindFilter} options={kindOptions} onChange={changeKind} ariaLabel={t('Lọc theo loại', 'Filter by kind')} />
            <button type="button" className="rh-link" onClick={() => (hasFilters ? clearFilters() : refetch())}>
              {hasFilters ? t('Xóa lọc', 'Clear') : t('Làm mới', 'Refresh')}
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
            {hasFilters ? (
              <>
                <span>{t('Không có lượt chạy nào khớp bộ lọc.', 'No runs match the filters.')}</span>
                <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                  {t('Đặt lại bộ lọc', 'Reset filters')}
                </Button>
              </>
            ) : offset === 0 ? (
              <span>{t('Chưa có lượt chạy nào. Nhấn Chạy để thực thi pipeline.', 'No runs yet. Press Run to execute the pipeline.')}</span>
            ) : (
              <span>{t('Không còn lượt chạy nào.', 'No more runs.')}</span>
            )}
          </div>
        ) : (
          <div className="rn-list thin-scrollbar">
            {runs.map((run) => (
              <button key={run.id} type="button" className={cn('rn-item', run.id === runId && 'on')} onClick={() => setRunId(run.id)}>
                <span className="rn-dot" data-s={run.status} />
                <div className="info">
                  <b>{run.id.slice(0, 8)}</b>
                  <small title={new Date(run.created_at).toLocaleString(dateLocale)}>
                    {formatKind(run.kind)} · {formatRelativeTime(run.created_at)} · {formatDuration(run)}
                  </small>
                </div>
                <RunBadge status={run.status} />
              </button>
            ))}
          </div>
        )}

        <div className="rn-pager">
          <Button type="button" variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>
            {t('Trước', 'Prev')}
          </Button>
          <span>{t(`Trang ${page}`, `Page ${page}`)}</span>
          <Button type="button" variant="outline" size="sm" disabled={runs.length < LIMIT} onClick={() => setOffset(offset + LIMIT)}>
            {t('Tiếp', 'Next')}
          </Button>
        </div>
      </aside>

      <section className="rh-main thin-scrollbar">
        {runId ? (
          <RunDetail workspaceId={workspaceId} runId={runId} readOnly={readOnly} onBack={() => setRunId(null)} />
        ) : (
          <div className="rh-placeholder">{t('Chọn một lượt chạy để xem chi tiết tiến độ và sự kiện.', 'Select a run to see its progress and events.')}</div>
        )}
      </section>
    </div>
  )
}
