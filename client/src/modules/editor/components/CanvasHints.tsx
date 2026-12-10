import { Panel } from '@xyflow/react'
import { cn } from '@/shared/lib/cn'
import { useLocale } from '@/shared/hooks/useLocale'
import { CheckIcon, CloseIcon, HandIcon, PanelIcon, TrashIcon } from '@/shared/components/ui/icons'

interface CanvasHintsProps {
  panning: boolean
  armed: boolean
  inspectorOpen: boolean
  selectedCount: number
  readOnly?: boolean
  onClear: () => void
}

export function CanvasHints({ panning, armed, inspectorOpen, selectedCount, readOnly = false, onClear }: CanvasHintsProps) {
  const { t } = useLocale()
  const multiple = selectedCount > 1
  return (
    <Panel position="bottom-center" className="canvas-hints">
      <div className="ch" role="note">
        <span className={cn('ch-item ch-pan', panning && 'on')}>
          <HandIcon />
          <kbd>Space</kbd>
          <span>{t('+ kéo để di chuyển vùng nhìn', '+ drag to pan')}</span>
        </span>
        {multiple && (
          <>
            <span className="ch-item on">
              <CheckIcon />
              <span>{t(`Đã chọn ${selectedCount} node`, `${selectedCount} nodes selected`)}</span>
            </span>
            <span className="ch-item">
              <PanelIcon />
              <span>{t('Nhấp vào một node để mở thiết lập', 'Click one node to inspect it')}</span>
            </span>
          </>
        )}
        {selectedCount === 1 && !inspectorOpen && (
          <span className={cn('ch-item', armed && 'on')}>
            <PanelIcon />
            <span>{t('Nhấp lần nữa để mở bảng thiết lập', 'Click again to open inspector')}</span>
          </span>
        )}
        {selectedCount > 0 && !readOnly && (
          <span className="ch-item">
            <TrashIcon />
            <kbd>Del</kbd>
            <span>{t('để xóa', 'to delete')}</span>
          </span>
        )}
        {selectedCount > 0 && (
          <button type="button" className="ch-clear" onClick={onClear}>
            <CloseIcon />
            <span>{t('Bỏ chọn', 'Deselect')}</span>
            <kbd>Esc</kbd>
          </button>
        )}
      </div>
    </Panel>
  )
}
