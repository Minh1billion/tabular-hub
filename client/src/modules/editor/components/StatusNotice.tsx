import { AlertIcon, CloseIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'

export interface Notice {
  message: string
  tone: 'info' | 'error'
}

interface StatusNoticeProps {
  notice: Notice | null
  saving: boolean
  showSaveState: boolean
  onDismiss: () => void
}

export function StatusNotice({ notice, saving, showSaveState, onDismiss }: StatusNoticeProps) {
  const { t } = useLocale()
  const error = notice?.tone === 'error' ? notice.message : null
  const info = notice?.tone === 'info' ? notice.message : null

  return (
    <div className="status-anchor">
      {(showSaveState || info) && (
        <span className={cn('save-state', saving && 'busy', info && 'info', error && 'error')} role="status">
          <i />
          <span className={info ? undefined : 'sv-text'}>{info ?? (saving ? t('Đang lưu…', 'Saving…') : t('Đã lưu', 'Saved'))}</span>
        </span>
      )}
      {error && (
        <div key={error} className={cn('status-bubble', !showSaveState && 'bare')} role="alert">
          <AlertIcon />
          <p>{error}</p>
          <button type="button" aria-label={t('Đóng thông báo', 'Dismiss')} onClick={onDismiss}>
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  )
}
