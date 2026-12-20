import { CSSProperties, memo, useEffect, useState } from 'react'
import { Handle, NodeProps, Position, useUpdateNodeInternals } from '@xyflow/react'
import { cn } from '@/shared/lib/cn'
import { Avatar } from '@/shared/components/ui/Avatar'
import { LockHolder } from '@/modules/collab/types'
import { NodeDescriptor } from '@/modules/editor/types'
import { NodeRunStatus } from '@/modules/runs/lib/progress'
import { CheckIcon, SyncIcon, TableIcon } from '@/shared/components/ui/icons'
import { NodeIcon } from '../nodes/icons'
import { NodeTip, countMissingParams, useHoverRect } from './NodeTip'
import { isMobileViewport } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { nodeLabel } from '../nodes/lib/nodeMeta'
import { isSourceType } from '../nodes/lib/source'

function focusOnMount(el: HTMLInputElement | null) {
  el?.focus()
}

export interface PipelineNodeData {
  label: string
  nodeType: string
  category?: string
  params: Record<string, unknown>
  descriptor?: NodeDescriptor
  hasError?: boolean
  blocked?: boolean
  errorMessages?: string[]
  highlighted?: boolean
  runStatus?: NodeRunStatus
  runProcessed?: number
  runTotal?: number
  runStale?: boolean
  armed?: boolean
  lockedBy?: LockHolder | null
  onRename?: (name: string) => void
  renameSignal?: number
  readOnly?: boolean
  [key: string]: unknown
}

function PipelineNodeView({ id, data, selected, dragging }: NodeProps) {
  const { t, dateLocale } = useLocale()
  const nodeData = data as PipelineNodeData
  const { label, nodeType, category = 'Transform', params, descriptor, hasError, blocked, errorMessages, highlighted, armed, lockedBy, onRename, renameSignal, readOnly, runStatus, runProcessed, runTotal, runStale } = nodeData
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

  const runLabels: Record<NodeRunStatus, string> = {
    pending: t('Chờ chạy', 'Pending'),
    running: t('Đang chạy', 'Running'),
    completed: t('Hoàn tất', 'Completed'),
    failed: t('Lỗi', 'Failed'),
    stopped: t('Đã dừng', 'Stopped'),
  }
  const runLabel = runStatus ? `${runLabels[runStatus]}${runStale ? ` (${t('đã sửa sau lần chạy', 'edited since the run')})` : ''}` : undefined
  const percent = runProcessed != null && runTotal ? Math.min(100, Math.round((runProcessed / runTotal) * 100)) : null
  const showProgress = runStatus === 'running' || ((runStatus === 'completed' || runStatus === 'failed' || runStatus === 'stopped') && runProcessed != null)
  const rows = runProcessed != null ? new Intl.NumberFormat(dateLocale, { notation: 'compact', maximumFractionDigits: 1 }).format(runProcessed) : null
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
      className={cn('nx', selected && 'selected', hasError && 'error', blocked && 'blocked', needsSetup && 'setup', highlighted && 'hl', Boolean(lockedBy) && 'locked', runStatus && `run-${runStatus}`, runStale && 'run-stale')}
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
          <Handle type="target" position={Position.Left} className={cn('nx-handle', isSourceType(nodeType) && 'off')} isConnectable={!isSourceType(nodeType)} />
        )}

        <NodeIcon type={nodeType} category={category} className="nx-icon" />

        {hasError && <span className="nx-badge err">!</span>}
        {needsSetup && <span className="nx-badge warn">!</span>}
        {selected && !lockedBy && (
          <span className="nx-badge sel" aria-hidden="true">
            <CheckIcon />
          </span>
        )}
        {runStatus && runStatus !== 'pending' && (
          <span className={cn('nx-run', runStatus, runStale && 'stale')} role="status" aria-label={runLabel}>
            {runStatus === 'failed' ? '✕' : runStatus === 'running' ? <SyncIcon /> : runStatus === 'completed' ? <CheckIcon /> : '■'}
          </span>
        )}

        {lockedBy && (
          <div className="nx-lock" title={t(`Đang được chỉnh sửa bởi ${lockedBy.name}`, `Being edited by ${lockedBy.name}`)}>
            <Avatar name={lockedBy.name} imageUrl={lockedBy.avatarUrl} size={16} />
            <span>{lockedBy.name}</span>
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
            ref={focusOnMount}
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
      {showProgress && (
        <div className={cn('nx-prog', runStatus, runStale && 'stale')}>
          {runStatus === 'running' && (
            <i className={cn('nx-bar', percent === null && 'indet')}>
              <b style={percent === null ? undefined : { width: `${percent}%` }} />
            </i>
          )}
          {rows && (
            <span className="nx-rows">
              <TableIcon />
              {rows}
              <em>{t('dòng', 'rows')}</em>
            </span>
          )}
          {runStatus === 'running' && percent !== null && <span>{percent}%</span>}
        </div>
      )}

      {rect && !isEditing && !dragging && !armed && (
        <NodeTip rect={rect} label={label} nodeType={nodeType} category={category} descriptor={descriptor} params={params} hasError={hasError} blocked={blocked} errorMessages={errorMessages} />
      )}
    </div>
  )
}

export const PipelineNode = memo(PipelineNodeView)
