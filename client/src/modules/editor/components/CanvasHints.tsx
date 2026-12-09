import { Panel } from '@xyflow/react'
import { cn } from '@/shared/lib/cn'
import { CheckIcon, CloseIcon, HandIcon, PanelIcon } from '@/shared/components/ui/icons'

interface CanvasHintsProps {
  panning: boolean
  armed: boolean
  inspectorOpen: boolean
  selectedCount: number
  onClear: () => void
}

export function CanvasHints({ panning, armed, inspectorOpen, selectedCount, onClear }: CanvasHintsProps) {
  const multiple = selectedCount > 1
  return (
    <Panel position="bottom-center" className="canvas-hints">
      <div className="ch" role="note">
        <span className={cn('ch-item ch-pan', panning && 'on')}>
          <HandIcon />
          <kbd>Space</kbd>
          <span>+ drag to pan</span>
        </span>
        {multiple && (
          <>
            <span className="ch-item on">
              <CheckIcon />
              <span>{selectedCount} nodes selected</span>
            </span>
            <span className="ch-item">
              <PanelIcon />
              <span>Click one node to inspect it</span>
            </span>
          </>
        )}
        {selectedCount === 1 && !inspectorOpen && (
          <span className={cn('ch-item', armed && 'on')}>
            <PanelIcon />
            <span>Click again to open inspector</span>
          </span>
        )}
        {selectedCount > 0 && (
          <button type="button" className="ch-clear" onClick={onClear}>
            <CloseIcon />
            <span>Deselect</span>
            <kbd>Esc</kbd>
          </button>
        )}
      </div>
    </Panel>
  )
}
