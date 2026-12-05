import { FormEvent, useEffect, useRef, useState } from 'react'
import { Modal } from '@/shared/components/ui/Modal'
import { Button } from '@/shared/components/ui/Button'
import { Badge } from '@/shared/components/ui/Badge'
import { Field } from '@/shared/components/ui/Field'
import { Segmented } from '@/shared/components/ui/Segmented'
import { TableIcon } from '@/shared/components/ui/icons'
import { cn } from '@/shared/lib/cn'
import { useRunTracking } from '@/modules/runs/hooks-tracking'
import { useRunEventHistory } from '@/modules/runs/hooks-event-history'
import { useExportDownloadUrl, useExportResource } from '../hooks'
import { TOUR_EXPORT_DONE_EVENT } from '@/modules/onboarding/events'

const AUTO_CLOSE_MS = 900
const FORMATS = ['csv', 'parquet', 'arrow', 'json'].map((value) => ({ value, label: value }))

interface ExportResourceDialogProps {
  workspaceId: string
  resourceKey: string
  onClose: () => void
}

export function ExportResourceDialog({ workspaceId, resourceKey, onClose }: ExportResourceDialogProps) {
  const [format, setFormat] = useState('csv')
  const [downloaded, setDownloaded] = useState(false)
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
    isLoading: isPreparingDownload,
    isError: isDownloadError,
    error: downloadError,
    refetch: refetchDownloadUrl,
  } = useExportDownloadUrl(workspaceId, resourceKey, run?.id, completed)

  const errorMessage = failed ? (lastEvent?.data?.error as string | undefined) : undefined
  const downloadFilename = `${resourceKey}.${format}`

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
    setDownloaded(true)
  }, [completed, downloadUrl, downloadFilename])

  useEffect(() => {
    if (!downloaded) return
    const timer = setTimeout(() => onCloseRef.current(), AUTO_CLOSE_MS)
    return () => clearTimeout(timer)
  }, [downloaded])

  function handleFormatChange(nextFormat: string) {
    downloadedRef.current = false
    setDownloaded(false)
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
    <Modal title="Export dataset" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="dlg-status" style={{ background: 'var(--white)' }}>
          <span className="cat-tile" data-cat="IO" style={{ width: 28, height: 28, border: 'var(--edge-thin)', borderRadius: 7 }}>
            <TableIcon className="w-3.5 h-3.5" />
          </span>
          <span className="grow font-mono font-semibold">{resourceKey}</span>
        </div>

        <Field label="Format">
          <Segmented value={format} options={FORMATS} onChange={handleFormatChange} className={cn(running && 'pointer-events-none opacity-60')} />
        </Field>

        {running && (
          <div className="dlg-progress">
            <div className="bar indet">
              <i />
            </div>
            <small>Preparing {downloadFilename}…</small>
          </div>
        )}

        {exportResource.isError && <div className="dlg-status fail">{exportResource.error.message}</div>}
        {isDownloadError && (
          <div className="dlg-status fail">
            {downloadError instanceof Error ? downloadError.message : 'Failed to prepare download link'}
          </div>
        )}

        {run && (
          <div className={cn('dlg-status', failed && 'fail', completed && 'ok')}>
            <Badge tone={failed ? 'error' : completed ? 'success' : 'pending'}>
              <i className={cn('bdot', running && 'live')} />
              {run.status}
            </Badge>
            {failed && <span className="grow">{errorMessage ?? 'Export failed'}</span>}
            {completed && (
              <span className="grow">{downloadUrl ? `Downloading ${downloadFilename}…` : 'Preparing download link…'}</span>
            )}
          </div>
        )}

        <div className="modal-actions">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {completed ? 'Close' : 'Cancel'}
          </Button>
          {completed ? (
            downloadUrl ? (
              <a
                href={downloadUrl}
                download={downloadFilename}
                className="btn btn-primary btn-sm"
                onClick={() => window.dispatchEvent(new Event(TOUR_EXPORT_DONE_EVENT))}
              >
                Download again
              </a>
            ) : isDownloadError ? (
              <Button type="button" size="sm" onClick={() => refetchDownloadUrl()}>
                Retry link
              </Button>
            ) : (
              <Button type="button" size="sm" loading={isPreparingDownload} disabled>
                Preparing…
              </Button>
            )
          ) : (
            <Button type="submit" size="sm" loading={exportResource.isPending} disabled={exportResource.isPending || running}>
              {exportResource.isPending ? 'Starting…' : running ? 'Exporting…' : 'Export'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
