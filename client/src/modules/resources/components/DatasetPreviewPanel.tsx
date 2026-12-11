import { useState } from 'react'
import { useLocale } from '@/shared/hooks/useLocale'
import { Button } from '@/shared/components/ui/Button'
import { IconButton } from '@/shared/components/ui/IconButton'
import { CloseIcon, TableIcon } from '@/shared/components/ui/icons'
import { DockState } from '@/modules/editor/components/DockState'
import { useResourcePreview } from '../hooks'
import { DataTable } from './DataTable'

const PAGE_SIZE = 20

interface DatasetPreviewPanelProps {
  workspaceId: string
  resourceKey: string | null
  onClose: () => void
}

export function DatasetPreviewPanel({ workspaceId, resourceKey, onClose }: DatasetPreviewPanelProps) {
  const { t } = useLocale()
  const [offset, setOffset] = useState(0)
  const [pageInput, setPageInput] = useState('1')

  const { data: preview, isLoading, isError } = useResourcePreview(workspaceId, resourceKey ?? '', PAGE_SIZE, offset)

  if (!resourceKey) {
    return (
      <DockState icon={<TableIcon />} title={t('Chưa chọn dataset', 'No dataset selected')}>
        {t('Chọn một dataset ở thanh bên, hoặc nhấp chuột phải vào node Nguồn trên canvas để xem trước dữ liệu.', 'Pick a dataset in the sidebar, or right-click a Source node on the canvas to preview its data.')}
      </DockState>
    )
  }

  const totalPages = preview ? Math.max(1, Math.ceil(preview.row_count / PAGE_SIZE)) : 1
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1

  function goToPage(page: number) {
    const clamped = Math.min(totalPages, Math.max(1, page))
    setOffset((clamped - 1) * PAGE_SIZE)
    setPageInput(String(clamped))
  }

  return (
    <div className="dsp">
      <div className="dsp-head">
        <div className="dsp-title">
          <span className="cat-tile" data-cat="IO">
            <TableIcon />
          </span>
          <h2>{resourceKey}</h2>
          {preview && (
            <span className="dsp-meta">
              {t(`${preview.returned_rows} / ${preview.row_count} dòng`, `${preview.returned_rows} / ${preview.row_count} rows`)}
            </span>
          )}
        </div>
        <div className="dsp-tools">
          <IconButton size="sm" flat tip={t('Đóng xem trước', 'Close preview')} data-tour="dsp-close" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
      </div>

      <div className="dsp-scroll thin-scrollbar">
        {isLoading && (
          <div className="dsp-skel">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="skeleton" />
            ))}
          </div>
        )}

        {isError && <p className="dsp-state">{t('Không thể tải dữ liệu xem trước.', 'Could not load the preview.')}</p>}

        {!isLoading && preview && preview.rows.length > 0 && <DataTable rows={preview.rows} offset={offset} />}

        {!isLoading && preview && preview.rows.length === 0 && <p className="dsp-state">{t('Dataset này chưa có dòng dữ liệu nào.', 'This dataset has no rows.')}</p>}
      </div>

      {preview && preview.row_count > PAGE_SIZE && (
        <div className="dsp-foot">
          <Button type="button" variant="outline" size="sm" onClick={() => goToPage(currentPage - 1)} disabled={offset === 0}>
            {t('Trước', 'Previous')}
          </Button>
          <span className="page-jump">
            {t('Trang', 'Page')}
            <input
              type="number"
              min={1}
              max={totalPages}
              value={pageInput}
              className="input"
              onChange={(event) => setPageInput(event.target.value)}
              onBlur={() => goToPage(Number(pageInput) || currentPage)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') goToPage(Number(pageInput) || currentPage)
              }}
            />
            {t(`/ ${totalPages}`, `of ${totalPages}`)}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => goToPage(currentPage + 1)} disabled={offset + PAGE_SIZE >= preview.row_count}>
            {t('Tiếp', 'Next')}
          </Button>
        </div>
      )}
    </div>
  )
}
