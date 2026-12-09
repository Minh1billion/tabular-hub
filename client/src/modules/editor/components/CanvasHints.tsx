import { Panel } from '@xyflow/react'
import { cn } from '@/shared/lib/cn'
import { HandIcon, PanelIcon } from '@/shared/components/ui/icons'

interface CanvasHintsProps {
  panning: boolean
  armed: boolean
  inspectorOpen: boolean
}

export function CanvasHints({ panning, armed, inspectorOpen }: CanvasHintsProps) {
  return (
    <Panel position="bottom-center" className="canvas-hints">
      <div className="ch" role="note">
        <span className={cn('ch-item ch-pan', panning && 'on')}>
          <HandIcon />
          <kbd>Space</kbd>
          <span>+ drag to pan</span>
        </span>
        {!inspectorOpen && (
          <span className={cn('ch-item', armed && 'on')}>
            <PanelIcon />
            <span>Click a selected node again to open inspector</span>
          </span>
        )}
      </div>
    </Panel>
  )
}
