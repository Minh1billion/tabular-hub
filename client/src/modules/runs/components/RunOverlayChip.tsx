import { AlertIcon, CheckIcon, CloseIcon, HistoryIcon, NodesIcon, PencilIcon, SyncIcon } from '@/shared/components/ui/icons'
import { IconButton } from '@/shared/components/ui/IconButton'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { RunOverlaySummary } from '../lib/overlay'

interface RunOverlayChipProps {
  summary: RunOverlaySummary
  onOpen: () => void
  onClear?: () => void
}

export function RunOverlayChip({ summary, onOpen, onClear }: RunOverlayChipProps) {
  const { t } = useLocale()
  const states = {
    queued: { icon: <HistoryIcon />, label: t('Chờ chạy', 'Queued') },
    running: { icon: <SyncIcon />, label: t('Đang chạy', 'Running') },
    completed: { icon: <CheckIcon />, label: t('Hoàn tất', 'Done') },
    failed: { icon: <AlertIcon />, label: t('Lỗi', 'Failed') },
    stopped: { icon: <CloseIcon />, label: t('Đã dừng', 'Stopped') },
  }
  const state = states[summary.phase]

  return (
    <div className="run-chip-wrap">
      <div className={cn('run-chip', summary.phase)} role="status">
        <button type="button" className="run-chip-main" onClick={onOpen} aria-label={t('Mở tiến trình chạy', 'Open run progress')}>
          <span className="run-chip-part run-chip-state">
            {state.icon}
            {state.label}
          </span>
          {summary.total > 0 && (
            <span className="run-chip-part">
              <NodesIcon />
              {summary.done}/{summary.total}
              <em>{t('bước', 'steps')}</em>
            </span>
          )}
          {summary.stale && (
            <span className="run-chip-part edited">
              <PencilIcon />
              {t('Đã sửa', 'Edited')}
            </span>
          )}
        </button>
        {onClear && (
          <IconButton size="sm" flat tip={t('Xóa dấu hiệu chạy', 'Clear run marks')} tipSide="bottom" onClick={onClear}>
            <CloseIcon className="w-3.5 h-3.5" />
          </IconButton>
        )}
      </div>
    </div>
  )
}
