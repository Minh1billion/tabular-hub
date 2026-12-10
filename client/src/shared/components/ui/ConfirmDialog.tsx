import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useLocale } from '@/shared/hooks/useLocale'
import { Button } from './Button'

interface ConfirmDialogProps {
  title: string
  description: string
  confirmLabel?: string
  loadingLabel?: string
  confirmVariant?: 'danger' | 'primary'
  onConfirm: () => void
  onCancel: () => void
  isLoading?: boolean
  error?: string | null
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  confirmVariant = 'danger',
  onConfirm,
  onCancel,
  isLoading = false,
  error,
}: ConfirmDialogProps) {
  const { t } = useLocale()
  const resolvedConfirmLabel = confirmLabel ?? t('Xóa', 'Delete')
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  const danger = confirmVariant === 'danger'

  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal" style={{ width: 'min(430px, 100%)' }}>
        <div className="dialog-body">
          <div className={`dialog-icon ${danger ? 'danger' : 'primary'}`}>
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              {danger ? <path d="M12 8v5m0 3.5v.01M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /> : <path d="M5 12.5 10 17.5 19 7" />}
            </svg>
          </div>
          <div>
            <h2 className="m-0 mb-1 text-[16px] font-bold">{title}</h2>
            <p>{description}</p>
          </div>
        </div>
        {error && <p className="err mb-3">{t(`Lỗi: ${error}`, `Error: ${error}`)}</p>}
        <div className="modal-actions">
          <Button ref={cancelRef} type="button" variant="outline" size="sm" onClick={onCancel} disabled={isLoading}>
            {t('Hủy', 'Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onConfirm}
            loading={isLoading}
            variant={danger ? 'solid-danger' : 'primary'}
          >
            {resolvedConfirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
