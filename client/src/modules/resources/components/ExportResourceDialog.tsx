import { FormEvent, useEffect, useRef, useState } from 'react'
import { Modal } from '@/shared/components/ui/Modal'
import { Button } from '@/shared/components/ui/Button'
import { Field } from '@/shared/components/ui/Field'
import { Segmented } from '@/shared/components/ui/Segmented'
import { TableIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { RunBadge } from '@/modules/runs/components/RunBadge'
import { useRunTracking } from '@/modules/runs/hooks-tracking'
import { useRunEventHistory } from '@/modules/runs/hooks-event-history'
import { useExportDownloadUrl, useExportResource } from '../hooks'
import { TOUR_EXPORT_DONE_EVENT } from '@/modules/onboarding/events'

const FORMATS = ['csv', 'parquet', 'arrow', 'json'].map((value) => ({ value, label: value }))

interface ExportResourceDialogProps {
  workspaceId: string
  resourceKey: string
  onClose: () => void
}

export function ExportResourceDialog({ workspaceId, resourceKey, onClose }: ExportResourceDialogProps) {
  const { t } = useLocale()
  const [format, setFormat] = useState('csv')
  const downloadedRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const exportResource = useExportResource(workspaceId, resourceKey)
  const { data: run } = useRunTracking(workspaceId, exportResource.data?.id)

  const running = Boolean(run) && run?.status !== 'completed' && run?.status !== 'failed'
  const failed = run?.status === 'failed'
  const completed = run?.status === 'completed'
  const { data: history } = useRunEventHistory(workspaceId, run?.id, failed)
  const lastEvent = history?.[history.length - 1]

  const {
    data: downloadUrl,
    isError: isDownloadError,
    error: downloadError,
    refetch: refetchDownloadUrl,
  } = useExportDownloadUrl(workspaceId, resourceKey, run?.id, completed)

  const errorMessage = failed ? (lastEvent?.data?.error as string | undefined) : undefined
  const downloadFilename = `${resourceKey}.${format}`
  // The dialog closes as soon as the download starts, so fetching the link still counts as exporting.
  const busy = running || (completed && !isDownloadError)

  useEffect(() => {
    if (!completed || !downloadUrl || downloadedRef.current) return
    downloadedRef.current = true
    const link = document.createElement('a')
    link.href = downloadUrl
    link.download = downloadFilename
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.dispatchEvent(new Event(TOUR_EXPORT_DONE_EVENT))
    onCloseRef.current()
  }, [completed, downloadUrl, downloadFilename])

  function handleFormatChange(nextFormat: string) {
    downloadedRef.current = false
    setFormat(nextFormat)
    if (exportResource.data || exportResource.isError) {
      exportResource.reset()
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    exportResource.mutate({ format })
  }

  return (
    <Modal title={t('Xuất dataset', 'Export dataset')} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="dlg-status" style={{ background: 'var(--white)' }}>
          <span className="cat-tile" data-cat="IO" style={{ width: 28, height: 28, border: 'var(--edge-thin)', borderRadius: 7 }}>
            <TableIcon className="w-3.5 h-3.5" />
          </span>
          <span className="grow font-mono font-semibold">{resourceKey}</span>
        </div>

        <Field label={t('Định dạng', 'Format')}>
          <Segmented value={format} options={FORMATS} onChange={handleFormatChange} className={cn(busy && 'pointer-events-none opacity-60')} />
        </Field>

        {busy && (
          <div className="dlg-progress">
            <div className="bar indet">
              <i />
            </div>
            <small>{t(`Đang chuẩn bị ${downloadFilename}…`, `Preparing ${downloadFilename}…`)}</small>
          </div>
        )}

        {exportResource.isError && <div className="dlg-status fail">{exportResource.error.message}</div>}
        {isDownloadError && (
          <div className="dlg-status fail">
            {downloadError instanceof Error ? downloadError.message : t('Không thể tạo liên kết tải xuống', 'Failed to prepare download link')}
          </div>
        )}

        {failed && (
          <div className="dlg-status fail">
            <RunBadge status={run.status} />
            <span className="grow">{errorMessage ?? t('Xuất dữ liệu thất bại', 'Export failed')}</span>
          </div>
        )}

        <div className="modal-actions">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t('Hủy', 'Cancel')}
          </Button>
          {isDownloadError ? (
            <Button type="button" size="sm" onClick={() => refetchDownloadUrl()}>
              {t('Thử lại liên kết', 'Retry link')}
            </Button>
          ) : (
            <Button type="submit" size="sm" loading={exportResource.isPending} disabled={exportResource.isPending || busy}>
              {exportResource.isPending ? t('Đang bắt đầu…', 'Starting…') : busy ? t('Đang xuất…', 'Exporting…') : t('Tải xuống', 'Export')}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
