import { CSSProperties, useEffect, useState } from 'react'
import { Handle, NodeProps, Position, useUpdateNodeInternals } from '@xyflow/react'
import { cn } from '@/shared/lib/cn'
import { Avatar } from '@/shared/components/ui/Avatar'
import { LockHolder } from '@/modules/collab/types'
import { NodeDescriptor } from '@/modules/editor/types'
import { NodeRunStatus } from '@/modules/runs/lib/progress'
import { CheckIcon, SyncIcon } from '@/shared/components/ui/icons'
import { NodeIcon, PencilIcon, TrashIcon } from '../nodes/icons'
import { NodeTip, countMissingParams, useHoverRect } from './NodeTip'
import { isMobileViewport } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { nodeLabel } from '../nodes/lib/nodeMeta'

export const NODE_DELETE_EVENT = 'canvas-node-delete'

export interface PipelineNodeData {
  label: string
  nodeType: string
  category?: string
  params: Record<string, unknown>
  descriptor?: NodeDescriptor
  hasError?: boolean
  errorMessages?: string[]
  highlighted?: boolean
  runStatus?: NodeRunStatus
  armed?: boolean
  lockedBy?: LockHolder | null
  onRename?: (name: string) => void
  renameSignal?: number
  readOnly?: boolean
  [key: string]: unknown
}

export function PipelineNode({ id, data, selected, dragging }: NodeProps) {
  const { t } = useLocale()
  const nodeData = data as PipelineNodeData
  const { label, nodeType, category = 'Transform', params, descriptor, hasError, errorMessages, highlighted, armed, lockedBy, onRename, renameSignal, readOnly, runStatus } = nodeData
  const locked = Boolean(lockedBy) || Boolean(readOnly)
  const { rect, show, hide } = useHoverRect()
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(label)

  useEffect(() => {
    if (dragging) hide()
  }, [dragging, hide])

  useEffect(() => {
    if (renameSignal && !locked) {
      setDraft(label)
      setIsEditing(true)
    }
  }, [renameSignal])

  function startEditing() {
    if (locked) return
    hide()
    setDraft(label)
    setIsEditing(true)
  }

  function submitRename() {
    const trimmed = draft.trim()
    setIsEditing(false)
    if (trimmed && trimmed !== label) onRename?.(trimmed)
    else setDraft(label)
  }

  function requestDelete() {
    if (locked) return
    hide()
    window.dispatchEvent(new CustomEvent<string>(NODE_DELETE_EVENT, { detail: id }))
  }

  const inPorts = descriptor?.fan_in ? descriptor.in_ports ?? [] : []
  const outPorts = descriptor && descriptor.ports_out.length > 1 ? descriptor.ports_out : []
  const needsSetup = !hasError && countMissingParams(descriptor, params) > 0
  const updateNodeInternals = useUpdateNodeInternals()
  const portsKey = `${inPorts.join('|')}#${outPorts.join('|')}`

  useEffect(() => {
    updateNodeInternals(id)
  }, [id, portsKey, updateNodeInternals])

  return (
    <div
      className={cn('nx', selected && 'selected', hasError && 'error', needsSetup && 'setup', highlighted && 'hl', Boolean(lockedBy) && 'locked', runStatus && `run-${runStatus}`)}
      style={lockedBy ? ({ '--lock': lockedBy.color } as CSSProperties) : undefined}
      data-cat={category}
      data-tour={`canvas-node-${nodeType}`}
      onPointerEnter={(event) => !dragging && event.pointerType === 'mouse' && !isMobileViewport() && show(event.currentTarget)}
      onPointerLeave={hide}
    >
      <div className="nx-tile">
        {inPorts.length === 2 ? (
          <>
            <Handle type="target" position={Position.Left} id={inPorts[0]} style={{ top: '30%' }} className="nx-handle" />
            <Handle type="target" position={Position.Left} id={inPorts[1]} style={{ top: '70%' }} className="nx-handle" />
          </>
        ) : (
          <Handle type="target" position={Position.Left} className="nx-handle" />
        )}

        <NodeIcon type={nodeType} category={category} className="nx-icon" />

        {hasError && <span className="nx-badge err">!</span>}
        {needsSetup && <span className="nx-badge warn">!</span>}
        {selected && !lockedBy && (
          <span className="nx-badge sel" aria-hidden="true">
            <CheckIcon />
          </span>
        )}
        {(runStatus === 'running' || runStatus === 'failed') && (
          <span className={`nx-run ${runStatus}`} role="status" aria-label={`Step ${runStatus}`}>
            {runStatus === 'failed' ? '✕' : <SyncIcon />}
          </span>
        )}

        {lockedBy && (
          <div className="nx-lock" title={t(`Đang được chỉnh sửa bởi ${lockedBy.name}`, `Being edited by ${lockedBy.name}`)}>
            <Avatar name={lockedBy.name} imageUrl={lockedBy.avatarUrl} size={16} />
            <span>{lockedBy.name}</span>
          </div>
        )}

        {!isEditing && !locked && (
          <div className="nx-bar nodrag nopan" onPointerDown={(event) => event.stopPropagation()}>
            <button type="button" aria-label={t('Đổi tên node', 'Rename node')} onClick={startEditing}>
              <PencilIcon />
            </button>
            <button type="button" className="danger" aria-label={t('Xóa node', 'Delete node')} onClick={requestDelete}>
              <TrashIcon />
            </button>
          </div>
        )}

        {outPorts.length > 0 ? (
          outPorts.map((port, index) => (
            <Handle
              key={port}
              type="source"
              position={Position.Right}
              id={port}
              style={{ top: `${((index + 1) / (outPorts.length + 1)) * 100}%` }}
              className="nx-handle"
            />
          ))
        ) : (
          <Handle type="source" position={Position.Right} className="nx-handle" />
        )}
      </div>

      <div className="nx-label">
        {isEditing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={submitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitRename()
              if (e.key === 'Escape') {
                setDraft(label)
                setIsEditing(false)
              }
            }}
            className="nodrag nopan"
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              e.stopPropagation()
              startEditing()
            }}
          >
            {label}
          </span>
        )}
      </div>
      {category !== 'Custom' && nodeLabel(nodeType) !== label && <small className="nx-type">{nodeLabel(nodeType)}</small>}

      {rect && !isEditing && !dragging && !armed && (
        <NodeTip rect={rect} label={label} nodeType={nodeType} category={category} descriptor={descriptor} params={params} hasError={hasError} errorMessages={errorMessages} />
      )}
    </div>
  )
}
