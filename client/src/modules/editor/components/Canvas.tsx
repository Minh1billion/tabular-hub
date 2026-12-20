import { MutableRefObject, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addEdge,
  Background,
  BackgroundVariant,
  Connection,
  Controls,
  Edge,
  MarkerType,
  MiniMap,
  Node,
  NodeTypes,
  Panel,
  ReactFlow,
  ReactFlowInstance,
  SelectionMode,
  useEdgesState,
  useKeyPress,
  useNodesState,
} from '@xyflow/react'
import { NodeDescriptor, NodeLibrary } from '@/modules/editor/types'
import { edgeKey, mergeSpecs, overlayElements } from '@/modules/collab/lib/merge'
import { LockHolder, LockTarget, lockKey } from '@/modules/collab/types'
import { Button } from '@/shared/components/ui/Button'
import { ContextMenu, ContextMenuItem } from '@/shared/components/ui/ContextMenu'
import { NODE_DROP_EVENT, NODE_TILE, PaletteDrop } from '@/modules/editor/nodes/lib/usePaletteDrag'
import { CategoryIcon, categoryOf } from '../nodes/category'
import { GraphConnection, GraphNode, GraphSpec } from '../types'
import { useHotkeys } from '@/shared/hooks/useHotkeys'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { bind } from '../shortcuts'
import { LayoutIcon, PencilIcon, TableIcon, TrashIcon, UnlinkIcon } from '@/shared/components/ui/icons'
import { autoLayout } from '../lib/autoLayout'
import { HistoryVersion, describeChange } from '../lib/historyDiff'
import { HistoryMenu } from './HistoryMenu'
import { nodeLabel } from '../nodes/lib/nodeMeta'
import { NodeRunInfo } from '@/modules/runs/lib/overlay'
import { PipelineNode, PipelineNodeData } from './PipelineNode'
import { CanvasHints } from './CanvasHints'
import { blockMessage, connectionBlock } from '../lib/graphRules'

const HISTORY_LIMIT = 100

interface HistoryEntry {
  spec: GraphSpec
  at: number
}
const PASTE_STEP = 32
const CHAIN_SPACING = 190
const LAYOUT = { columnGap: CHAIN_SPACING, rowGap: 130, componentGap: 40 }

type CanvasContextMenu =
  | { type: 'node'; id: string; x: number; y: number }
  | { type: 'edge'; id: string; x: number; y: number }
  | { type: 'pane'; x: number; y: number }

function datasetKeyOf(node: Node | undefined) {
  if (!node) return null
  const data = node.data as PipelineNodeData
  const key = data.params?.key
  return data.nodeType === 'fetch_internal' && typeof key === 'string' && key ? key : null
}

export interface CanvasActions {
  updateParams: (id: string, params: Record<string, unknown>) => void
  rename: (id: string, name: string) => void
  deselect: () => void
  connectNodes: (source: string, target: string) => void
  arrangeChain: (ids: string[]) => void
  deselectElements: (targets: LockTarget[]) => void
  applyRemote: (merged: GraphSpec, previousBase: GraphSpec, remote: GraphSpec) => void
  replaceSpec: (next: GraphSpec) => void
  removeNodes: (ids: string[]) => void
}

type LockMap = Record<string, LockHolder>

const nodeTypes: NodeTypes = { pipeline: PipelineNode }

const defaultEdgeOptions = {
  type: 'smoothstep',
  markerEnd: { type: MarkerType.ArrowClosed, color: '#8b9089', width: 14, height: 14 },
}

const edgeId = edgeKey

function patchList<T>(current: T[], fn: (item: T) => T): T[] {
  let changed = false
  const next = current.map((item) => {
    const result = fn(item)
    if (result !== item) changed = true
    return result
  })
  return changed ? next : current
}

function sameMessages(a?: string[], b?: string[]) {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  return a.every((message, index) => message === b[index])
}

function toFlowNodes(
  nodes: GraphNode[],
  descriptors: Map<string, NodeDescriptor>,
  categories: Map<string, string>,
  onRename: (id: string, name: string) => void,
  selectedNodeId: string | null,
  locks: LockMap,
): Node[] {
  return nodes.map((node) => {
    const lockedBy = locks[lockKey('node', node.id)] ?? null
    return {
    id: node.id,
    type: 'pipeline',
    position: node.position,
    selected: !lockedBy && node.id === selectedNodeId,
    draggable: !lockedBy,
    selectable: !lockedBy,
    deletable: !lockedBy,
    data: {
      label: node.name,
      nodeType: node.type,
      category: categories.get(node.type) ?? 'Transform',
      params: node.params,
      descriptor: descriptors.get(node.type),
      lockedBy,
      onRename: (name: string) => onRename(node.id, name),
    } satisfies PipelineNodeData,
    }
  })
}

function lockedEdgeProps(holder: LockHolder | undefined): Partial<Edge> {
  if (!holder) return { selectable: true, deletable: true, label: undefined, style: undefined, className: undefined, selected: undefined }
  return {
    selectable: false,
    deletable: false,
    selected: false,
    label: holder.name,
    className: 'edge-locked',
    style: { stroke: holder.color, strokeWidth: 2.5 },
    labelStyle: { fill: holder.color, fontWeight: 600, fontSize: 11 },
    labelBgStyle: { fill: 'var(--white)', fillOpacity: 0.95 },
    labelBgPadding: [4, 2],
    labelBgBorderRadius: 6,
  }
}

function toFlowEdges(connections: GraphConnection[], locks: LockMap): Edge[] {
  return connections.map((connection) => {
    const id = edgeId(connection)
    return {
      id,
      source: connection.from,
      target: connection.to,
      sourceHandle: connection.on,
      targetHandle: connection.into,
      ...lockedEdgeProps(locks[lockKey('edge', id)]),
    }
  })
}

function toGraphSpec(name: string, nodes: Node[], edges: Edge[]): GraphSpec {
  return {
    name,
    nodes: nodes.map((node) => {
      const data = node.data as PipelineNodeData
      return {
        id: node.id,
        type: data.nodeType,
        name: data.label,
        params: (data.params as Record<string, unknown>) ?? {},
        position: { x: node.position.x, y: node.position.y },
      }
    }),
    connections: edges.map((edge) => ({
      from: edge.source,
      to: edge.target,
      ...(edge.sourceHandle ? { on: edge.sourceHandle } : {}),
      ...(edge.targetHandle ? { into: edge.targetHandle } : {}),
    })),
  }
}

interface CanvasProps {
  spec: GraphSpec
  onBlocked?: (message: string) => void
  onSpecChange: (spec: GraphSpec) => void
  nodeLibrary?: NodeLibrary
  nodeErrors?: Record<string, string[]>
  blockedIds?: ReadonlySet<string>
  focusNodeId?: string | null
  highlightNodeId?: string | null
  runInfo?: Record<string, NodeRunInfo>
  runChip?: ReactNode
  selectedNodeId: string | null
  onSelectedNodeIdChange: (id: string | null) => void
  onNodeOpen: (id: string) => void
  inspectorOpen: boolean
  onSelectionTargetsChange: (targets: LockTarget[]) => void
  locks: LockMap
  actionsRef: MutableRefObject<CanvasActions | null>
  readOnly?: boolean
  onPreviewDataset: (key: string) => void
  paneMenuItems?: ContextMenuItem[]
}

export function Canvas({
  spec,
  onSpecChange,
  nodeLibrary,
  nodeErrors,
  blockedIds,
  onBlocked,
  focusNodeId,
  highlightNodeId,
  runInfo,
  runChip,
  selectedNodeId,
  onSelectedNodeIdChange,
  onNodeOpen,
  inspectorOpen,
  onSelectionTargetsChange,
  locks,
  actionsRef,
  readOnly = false,
  onPreviewDataset,
  paneMenuItems = [],
}: CanvasProps) {
  const isMobile = useIsMobile()
  const { t } = useLocale()
  const panKeyPressed = useKeyPress('Space')
  const locksRef = useRef(locks)
  locksRef.current = locks
  const readOnlyRef = useRef(readOnly)
  readOnlyRef.current = readOnly

  const descriptors = useMemo(() => {
    const map = new Map<string, NodeDescriptor>()
    nodeLibrary?.builtin.forEach((descriptor) => map.set(descriptor.type, descriptor))
    nodeLibrary?.custom.forEach((descriptor) => map.set(descriptor.type, descriptor))
    return map
  }, [nodeLibrary])

  const categories = useMemo(() => {
    const map = new Map<string, string>()
    nodeLibrary?.builtin.forEach((descriptor) => map.set(descriptor.type, categoryOf(descriptor)))
    nodeLibrary?.custom.forEach((descriptor) => map.set(descriptor.type, 'Custom'))
    return map
  }, [nodeLibrary])

  const setNodesRef = useRef<React.Dispatch<React.SetStateAction<Node[]>>>(() => {})
  function renameNode(id: string, name: string) {
    if (readOnlyRef.current) return
    pushHistory()
    setNodesRef.current((current) =>
      current.map((node) => (node.id === id ? { ...node, data: { ...node.data, label: name } } : node)),
    )
  }

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(
    toFlowNodes(spec.nodes, descriptors, categories, renameNode, selectedNodeId, locks),
  )
  setNodesRef.current = setNodes
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(toFlowEdges(spec.connections, locks))
  const [contextMenu, setContextMenu] = useState<CanvasContextMenu | null>(null)
  const reactFlowInstance = useRef<ReactFlowInstance | null>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)

  const latestRef = useRef({ name: spec.name, nodes, edges })
  latestRef.current = { name: spec.name, nodes, edges }
  const pastRef = useRef<HistoryEntry[]>([])
  const futureRef = useRef<HistoryEntry[]>([])
  const currentAtRef = useRef(Date.now())
  const droppedRef = useRef(false)
  const [, setHistoryTick] = useState(0)
  const lastPushRef = useRef<{ key: string; time: number } | null>(null)
  const clipboardRef = useRef<{ nodes: GraphNode[]; connections: GraphConnection[] } | null>(null)
  const pasteCountRef = useRef(0)

  const snapshot = useCallback(() => toGraphSpec(latestRef.current.name, latestRef.current.nodes, latestRef.current.edges), [])

  const pushHistory = useCallback(
    (key?: string) => {
      const now = Date.now()
      const last = lastPushRef.current
      if (key && last?.key === key && now - last.time < 1000) {
        lastPushRef.current = { key, time: now }
        currentAtRef.current = now
        return
      }
      lastPushRef.current = key ? { key, time: now } : null
      if (pastRef.current.length >= HISTORY_LIMIT) droppedRef.current = true
      pastRef.current = [...pastRef.current.slice(-(HISTORY_LIMIT - 1)), { spec: snapshot(), at: currentAtRef.current }]
      currentAtRef.current = now
      futureRef.current = []
      setHistoryTick((value) => value + 1)
    },
    [snapshot],
  )

  function lockedKeys() {
    return new Set(Object.keys(locksRef.current))
  }

  function restore(snapshotTarget: GraphSpec) {
    const target = overlayElements(snapshotTarget, snapshot(), lockedKeys())
    setNodes(toFlowNodes(target.nodes, descriptors, categories, renameNode, null, locksRef.current))
    setEdges(toFlowEdges(target.connections, locksRef.current))
    onSelectedNodeIdChange(null)
  }

  function undo() {
    if (readOnlyRef.current) return false
    const previous = pastRef.current[pastRef.current.length - 1]
    if (!previous) return false
    pastRef.current = pastRef.current.slice(0, -1)
    futureRef.current = [...futureRef.current, { spec: snapshot(), at: currentAtRef.current }]
    currentAtRef.current = previous.at
    lastPushRef.current = null
    restore(previous.spec)
    setHistoryTick((value) => value + 1)
    return true
  }

  function redo() {
    if (readOnlyRef.current) return false
    const next = futureRef.current[futureRef.current.length - 1]
    if (!next) return false
    futureRef.current = futureRef.current.slice(0, -1)
    pastRef.current = [...pastRef.current, { spec: snapshot(), at: currentAtRef.current }]
    currentAtRef.current = next.at
    lastPushRef.current = null
    restore(next.spec)
    setHistoryTick((value) => value + 1)
    return true
  }

  function timeline(): HistoryEntry[] {
    return [...pastRef.current, { spec: snapshot(), at: currentAtRef.current }, ...[...futureRef.current].reverse()]
  }

  function historyVersions(): HistoryVersion[] {
    const states = timeline()
    const current = pastRef.current.length
    return states.map((state, index) => ({
      index,
      at: state.at,
      status: index < current ? 'past' : index === current ? 'current' : 'future',
      label:
        index === 0
          ? droppedRef.current
            ? t('Mốc cũ nhất còn lưu', 'Oldest saved state')
            : t('Trạng thái lúc mở', 'State when opened')
          : describeChange(states[index - 1].spec, state.spec, t),
    }))
  }

  function jumpToVersion(target: number) {
    if (readOnlyRef.current) return
    const states = timeline()
    const picked = states[target]
    if (!picked || target === pastRef.current.length) return
    pastRef.current = states.slice(0, target)
    futureRef.current = states.slice(target + 1).reverse()
    currentAtRef.current = picked.at
    lastPushRef.current = null
    restore(picked.spec)
    setHistoryTick((value) => value + 1)
  }

  function copySelection() {
    const picked = nodes.filter((node) => node.selected)
    if (picked.length === 0) return false
    const ids = new Set(picked.map((node) => node.id))
    clipboardRef.current = {
      nodes: toGraphSpec(spec.name, picked, []).nodes,
      connections: toGraphSpec(spec.name, [], edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))).connections,
    }
    pasteCountRef.current = 0
    return true
  }

  function pasteClipboard() {
    if (readOnlyRef.current) return false
    const clip = clipboardRef.current
    if (!clip) return false
    pasteCountRef.current += 1
    const offset = PASTE_STEP * pasteCountRef.current
    const idMap = new Map(clip.nodes.map((node) => [node.id, crypto.randomUUID()]))
    const addedNodes = clip.nodes.map((node) => ({
      ...node,
      id: idMap.get(node.id)!,
      position: { x: node.position.x + offset, y: node.position.y + offset },
      params: JSON.parse(JSON.stringify(node.params)) as Record<string, unknown>,
    }))
    const addedConnections = clip.connections.map((connection) => ({
      ...connection,
      from: idMap.get(connection.from)!,
      to: idMap.get(connection.to)!,
    }))
    pushHistory()
    setNodes((current) => [
      ...current.map((node) => (node.selected ? { ...node, selected: false } : node)),
      ...toFlowNodes(addedNodes, descriptors, categories, renameNode, null, locksRef.current).map((node) => ({ ...node, selected: true })),
    ])
    setEdges((current) => [
      ...current.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)),
      ...toFlowEdges(addedConnections, locksRef.current),
    ])
    return true
  }

  function duplicateSelection() {
    return copySelection() && pasteClipboard()
  }

  function touchesForeignLock(removedIds: Set<string>, removedEdgeIds: Set<string>) {
    const current = locksRef.current
    for (const id of removedIds) if (current[lockKey('node', id)]) return true
    for (const id of removedEdgeIds) if (current[lockKey('edge', id)]) return true
    return edges.some(
      (edge) => (removedIds.has(edge.source) || removedIds.has(edge.target)) && current[lockKey('edge', edge.id)],
    )
  }

  function deleteSelection() {
    if (readOnlyRef.current) return false
    const removedIds = new Set(nodes.filter((node) => node.selected).map((node) => node.id))
    const removedEdgeIds = new Set(edges.filter((edge) => edge.selected).map((edge) => edge.id))
    const hasEdges = removedEdgeIds.size > 0
    if (removedIds.size === 0 && !hasEdges) return false
    if (touchesForeignLock(removedIds, removedEdgeIds)) return true
    pushHistory()
    setNodes((current) => current.filter((node) => !removedIds.has(node.id)))
    setEdges((current) => current.filter((edge) => !edge.selected && !removedIds.has(edge.source) && !removedIds.has(edge.target)))
    onSelectedNodeIdChange(null)
    return true
  }

  function renameSelected(event: KeyboardEvent) {
    if (readOnlyRef.current) return false
    if (event.key === 'Enter' && (event.target as HTMLElement).closest('button, a, [role="button"]')) return false
    const picked = nodes.filter((node) => node.selected && !locksRef.current[lockKey('node', node.id)])
    if (picked.length !== 1) return false
    setNodes((current) =>
      current.map((node) => (node.id === picked[0].id ? { ...node, data: { ...node.data, renameSignal: Date.now() } } : node)),
    )
    return true
  }

  function fitAll() {
    reactFlowInstance.current?.fitView({ duration: 300, padding: 0.2 })
    return true
  }

  function zoomSelected() {
    const picked = nodes.filter((node) => node.selected)
    if (picked.length === 0) return false
    reactFlowInstance.current?.fitView({ nodes: picked.map((node) => ({ id: node.id })), duration: 300, padding: 0.6, maxZoom: 1.5 })
    return true
  }

  function autoArrange() {
    if (readOnlyRef.current) return false
    const { nodes: current, edges: links } = latestRef.current
    const movable = current.filter((node) => !locksRef.current[lockKey('node', node.id)])
    if (movable.length === 0) return false
    const positions = autoLayout(
      current.map((node) => ({ id: node.id, x: node.position.x, y: node.position.y })),
      links.map((edge) => ({ source: edge.source, target: edge.target })),
      LAYOUT,
    )
    pushHistory()
    setNodes((existing) =>
      existing.map((node) => {
        const next = positions.get(node.id)
        return next && !locksRef.current[lockKey('node', node.id)] ? { ...node, position: next } : node
      }),
    )
    setTimeout(() => reactFlowInstance.current?.fitView({ duration: 400, padding: 0.25, maxZoom: 1.2 }), 80)
    return true
  }

  function clearSelection() {
    if (!nodes.some((node) => node.selected) && !edges.some((edge) => edge.selected)) return false
    setNodes((current) => current.map((node) => (node.selected ? { ...node, selected: false } : node)))
    setEdges((current) => current.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)))
    onSelectedNodeIdChange(null)
    return true
  }

  function deselectFromKey() {
    if (!nodes.some((node) => node.selected) && !edges.some((edge) => edge.selected)) return false
    window.setTimeout(clearSelection, 0)
    return true
  }

  useHotkeys([
    ...(readOnly
      ? []
      : [
          ...bind('undo', undo),
          ...bind('redo', redo),
          ...bind('paste', pasteClipboard),
          ...bind('duplicate', duplicateSelection),
          ...bind('remove', deleteSelection),
          ...bind('rename', renameSelected),
        ]),
    ...bind('copy', () => !window.getSelection()?.toString() && copySelection()),
    ...bind('fit', fitAll),
    ...bind('zoomSelected', zoomSelected),
    ...bind('deselect', deselectFromKey),
  ])

  actionsRef.current = {
    replaceSpec: (next) => {
      if (readOnlyRef.current) return
      pushHistory()
      const positions = autoLayout(
        next.nodes.map((node) => ({ id: node.id, x: node.position.x, y: node.position.y })),
        next.connections.map((connection) => ({ source: connection.from, target: connection.to })),
        LAYOUT,
      )
      restore({ ...next, nodes: next.nodes.map((node) => ({ ...node, position: positions.get(node.id) ?? node.position })) })
      setTimeout(() => reactFlowInstance.current?.fitView({ duration: 400, padding: 0.25, maxZoom: 1.2 }), 80)
    },
    removeNodes: (ids) => {
      if (readOnlyRef.current || ids.length === 0) return
      const targets = new Set(ids)
      pushHistory()
      setNodes((current) => current.filter((node) => !targets.has(node.id)))
      setEdges((current) => current.filter((edge) => !targets.has(edge.source) && !targets.has(edge.target)))
      onSelectedNodeIdChange(null)
    },
    updateParams: (id, params) => {
      if (readOnlyRef.current) return
      if (locksRef.current[lockKey('node', id)]) return
      pushHistory(`params:${id}`)
      setNodes((current) => current.map((node) => (node.id === id ? { ...node, data: { ...node.data, params } } : node)))
    },
    rename: renameNode,
    connectNodes: (source, target) => {
      if (readOnlyRef.current || source === target) return
      pushHistory()
      setEdges((current) => addEdge({ source, target, sourceHandle: null, targetHandle: null }, current))
    },
    arrangeChain: (ids) => {
      if (readOnlyRef.current || ids.length === 0) return
      const first = latestRef.current.nodes.find((node) => node.id === ids[0])
      if (!first) return
      pushHistory()
      const index = new Map(ids.map((id, i) => [id, i]))
      setNodes((current) =>
        current.map((node) => {
          const i = index.get(node.id)
          if (i === undefined || locksRef.current[lockKey('node', node.id)]) return node
          return { ...node, position: { x: first.position.x + i * CHAIN_SPACING, y: first.position.y } }
        }),
      )
      setTimeout(() => reactFlowInstance.current?.fitView({ duration: 400, padding: 0.25, maxZoom: 1.2 }), 80)
    },
    deselect: () => {
      setNodes((current) => current.map((node) => (node.selected ? { ...node, selected: false } : node)))
      setEdges((current) => current.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)))
      onSelectedNodeIdChange(null)
    },
    deselectElements: (targets) => {
      const nodeIds = new Set(targets.filter((target) => target.kind === 'node').map((target) => target.id))
      const edgeIds = new Set(targets.filter((target) => target.kind === 'edge').map((target) => target.id))
      setNodes((current) => current.map((node) => (nodeIds.has(node.id) && node.selected ? { ...node, selected: false } : node)))
      setEdges((current) => current.map((edge) => (edgeIds.has(edge.id) && edge.selected ? { ...edge, selected: false } : edge)))
    },
    applyRemote: (merged, previousBase, remote) => {
      pastRef.current = pastRef.current.map((entry) => ({ ...entry, spec: mergeSpecs(previousBase, entry.spec, remote) }))
      futureRef.current = futureRef.current.map((entry) => ({ ...entry, spec: mergeSpecs(previousBase, entry.spec, remote) }))
      const fresh = toFlowNodes(merged.nodes, descriptors, categories, renameNode, null, locksRef.current)
      setNodes((current) => {
        const previous = new Map(current.map((node) => [node.id, node]))
        return fresh.map((node) => {
          const existing = previous.get(node.id)
          if (!existing) return node
          if (existing.dragging) return existing
          return { ...existing, ...node, selected: node.selectable === false ? false : existing.selected, data: { ...existing.data, ...node.data } }
        })
      })
      setEdges((current) => {
        const previous = new Map(current.map((edge) => [edge.id, edge]))
        return toFlowEdges(merged.connections, locksRef.current).map((edge) => {
          const existing = previous.get(edge.id)
          return existing ? { ...existing, ...edge, selected: edge.selectable === false ? false : existing.selected } : edge
        })
      })
    },
  }

  useEffect(() => {
    setNodes((current) =>
      patchList(current, (node) => {
        const lockedBy = locks[lockKey('node', node.id)] ?? null
        const currentLock = (node.data.lockedBy as LockHolder | null | undefined) ?? null
        if (lockedBy?.userId === currentLock?.userId && Boolean(lockedBy) === Boolean(currentLock)) return node
        return {
          ...node,
          selected: lockedBy ? false : node.selected,
          draggable: !lockedBy,
          selectable: !lockedBy,
          deletable: !lockedBy,
          data: { ...node.data, lockedBy },
        }
      }),
    )
    setEdges((current) =>
      patchList(current, (edge) => {
        const holder = locks[lockKey('edge', edge.id)]
        if (Boolean(holder) === (edge.selectable === false) && (!holder || edge.label === holder.name)) return edge
        return { ...edge, ...lockedEdgeProps(holder) }
      }),
    )
  }, [locks])

  useEffect(() => {
    setNodes((current) =>
      patchList(current, (node) => (Boolean(node.data.readOnly) === readOnly ? node : { ...node, data: { ...node.data, readOnly } })),
    )
  }, [readOnly, nodes.length, setNodes])

  const guardedNodesChange: typeof onNodesChange = useCallback(
    (changes) => onNodesChange(readOnlyRef.current ? changes.filter((c) => c.type === 'select' || c.type === 'dimensions') : changes),
    [onNodesChange],
  )
  const guardedEdgesChange: typeof onEdgesChange = useCallback(
    (changes) => onEdgesChange(readOnlyRef.current ? changes.filter((c) => c.type === 'select') : changes),
    [onEdgesChange],
  )

  useEffect(() => {
    setNodes((current) =>
      patchList(current, (node) => {
        const type = (node.data as PipelineNodeData).nodeType
        const descriptor = descriptors.get(type)
        const category = categories.get(type) ?? 'Transform'
        if (node.data.descriptor === descriptor && node.data.category === category) return node
        return { ...node, data: { ...node.data, descriptor, category } }
      }),
    )
  }, [descriptors, categories])

  useEffect(() => {
    setNodes((current) =>
      patchList(current, (node) => (Boolean(node.data.highlighted) === (node.id === highlightNodeId) ? node : { ...node, data: { ...node.data, highlighted: node.id === highlightNodeId } })),
    )
  }, [highlightNodeId, setNodes])

  useEffect(() => {
    setNodes((current) =>
      patchList(current, (node) => {
        const messages = nodeErrors?.[node.id]
        if (Boolean(node.data.hasError) === Boolean(messages) && sameMessages(node.data.errorMessages as string[] | undefined, messages)) return node
        return { ...node, data: { ...node.data, hasError: Boolean(messages), errorMessages: messages } }
      }),
    )
  }, [nodeErrors, setNodes])

  useEffect(() => {
    if (!focusNodeId) return
    if (!locksRef.current[lockKey('node', focusNodeId)]) {
      setNodes((current) => current.map((node) => ({ ...node, selected: node.id === focusNodeId })))
      onSelectedNodeIdChange(focusNodeId)
    }
    const target = nodes.find((node) => node.id === focusNodeId)
    if (target && reactFlowInstance.current) {
      reactFlowInstance.current.setCenter(target.position.x + 80, target.position.y, { zoom: 1, duration: 300 })
    }
  }, [focusNodeId])

  const blockFor = useCallback(
    (source: string | null, target: string | null, targetHandle?: string | null) => {
      if (!source || !target) return null
      const targetType = (nodes.find((node) => node.id === target)?.data as PipelineNodeData | undefined)?.nodeType ?? ''
      const existing = edges.map((edge) => ({ from: edge.source, to: edge.target, port: edge.targetHandle }))
      return connectionBlock({ from: source, to: target, port: targetHandle }, existing, targetType, descriptors.get(targetType))
    },
    [nodes, edges, descriptors],
  )
  const rejection = useRef<string | null>(null)

  const isValidConnection = useCallback(
    (candidate: Connection | Edge) => {
      const block = blockFor(candidate.source, candidate.target, candidate.targetHandle)
      rejection.current = block ? blockMessage(block) : null
      return block === null
    },
    [blockFor],
  )

  const onConnect = useCallback(
    (connection: Connection) => {
      if (readOnlyRef.current) return
      const block = blockFor(connection.source, connection.target, connection.targetHandle)
      if (block) {
        onBlocked?.(blockMessage(block))
        return
      }
      pushHistory()
      setEdges((current) => addEdge(connection, current))
    },
    [blockFor, onBlocked, setEdges, pushHistory],
  )

  useEffect(() => {
    function onPaletteDrop(event: Event) {
      if (readOnlyRef.current) return
      const { nodeType, label, params, x, y, width } = (event as CustomEvent<PaletteDrop>).detail
      if (!nodeType || !reactFlowInstance.current) return

      const position = reactFlowInstance.current.screenToFlowPosition({ x: x - width / 2, y: y - NODE_TILE / 2 })

      const id = crypto.randomUUID()
      pushHistory()
      setNodes((current) => [
        ...current,
        {
          id,
          type: 'pipeline',
          position,
          data: {
            label: label ?? nodeLabel(nodeType),
            nodeType,
            category: categories.get(nodeType) ?? 'Transform',
            params: params ?? {},
            descriptor: descriptors.get(nodeType),
            onRename: (name: string) => renameNode(id, name),
          } satisfies PipelineNodeData,
        },
      ])
    }

    window.addEventListener(NODE_DROP_EVENT, onPaletteDrop)
    return () => window.removeEventListener(NODE_DROP_EVENT, onPaletteDrop)
  }, [descriptors, categories, setNodes, pushHistory])

  const onNodeContextMenu = useCallback((event: React.MouseEvent, node: Node) => {
    event.preventDefault()
    const editable = !readOnlyRef.current && !locksRef.current[lockKey('node', node.id)]
    if (!editable && !datasetKeyOf(node)) return
    setContextMenu({ type: 'node', id: node.id, x: event.clientX, y: event.clientY })
  }, [])

  const onEdgeContextMenu = useCallback((event: React.MouseEvent, edge: Edge) => {
    event.preventDefault()
    if (locksRef.current[lockKey('edge', edge.id)]) return
    setContextMenu({ type: 'edge', id: edge.id, x: event.clientX, y: event.clientY })
  }, [])

  const deleteNode = useCallback(
    (id: string) => {
      if (readOnlyRef.current) return
      const current = locksRef.current
      if (current[lockKey('node', id)]) return
      if (edges.some((edge) => (edge.source === id || edge.target === id) && current[lockKey('edge', edge.id)])) return
      pushHistory()
      setNodes((current) => current.filter((node) => node.id !== id))
      setEdges((current) => current.filter((edge) => edge.source !== id && edge.target !== id))
      if (selectedNodeId === id) onSelectedNodeIdChange(null)
    },
    [setNodes, setEdges, edges, selectedNodeId, onSelectedNodeIdChange, pushHistory],
  )

  const deleteEdge = useCallback(
    (id: string) => {
      if (readOnlyRef.current) return
      if (locksRef.current[lockKey('edge', id)]) return
      pushHistory()
      setEdges((current) => current.filter((edge) => edge.id !== id))
    },
    [setEdges, pushHistory],
  )

  const armedRef = useRef<string | null>(null)
  const [armed, setArmed] = useState(false)
  const hintTimerRef = useRef<number>()

  function setHint(id: string | null) {
    window.clearTimeout(hintTimerRef.current)
    setArmed(id !== null)
    setNodes((current) =>
      patchList(current, (node) => (Boolean(node.data.armed) === (node.id === id) ? node : { ...node, data: { ...node.data, armed: node.id === id } })),
    )
    if (id) hintTimerRef.current = window.setTimeout(() => setHint(null), 2800)
  }

  function disarm() {
    if (armedRef.current === null) return
    armedRef.current = null
    setHint(null)
  }

  useEffect(() => () => window.clearTimeout(hintTimerRef.current), [])

  const lastPushedSpecRef = useRef<string | null>(null)

  useEffect(() => {
    if (readOnly) return
    if (nodes.some((node) => node.dragging)) return
    const nextSpec = toGraphSpec(spec.name, nodes, edges)
    const serialized = JSON.stringify(nextSpec)
    if (serialized === lastPushedSpecRef.current) return
    lastPushedSpecRef.current = serialized
    onSpecChange(nextSpec)
  }, [nodes, edges, readOnly])

  const displayNodes = useMemo(
    () =>
      nodes.map((node) => {
        const info = runInfo?.[node.id]
        const blocked = Boolean(blockedIds?.has(node.id))
        if (!info && !blocked) return node
        const data = info ? { ...node.data, runStatus: info.status, runProcessed: info.processed, runTotal: info.total, runStale: info.stale } : node.data
        return { ...node, data: blocked ? { ...data, blocked } : data }
      }),
    [nodes, runInfo, blockedIds],
  )

  const displayEdges = useMemo(
    () =>
      runInfo || blockedIds?.size
        ? edges.map((edge) => {
            if (runInfo?.[edge.target]?.status === 'running') return { ...edge, animated: true, className: 'run-active' }
            if (blockedIds?.has(edge.target)) return { ...edge, className: edge.className ? `${edge.className} blocked` : 'blocked' }
            return edge
          })
        : edges,
    [edges, runInfo, blockedIds],
  )

  const selectedCount = useMemo(() => nodes.filter((node) => node.selected).length, [nodes])

  const closeMenu = () => setContextMenu(null)

  const nodeMenuItems: ContextMenuItem[] = []
  if (contextMenu?.type === 'node') {
    const menuNodeId = contextMenu.id
    const datasetKey = datasetKeyOf(nodes.find((node) => node.id === menuNodeId))
    if (datasetKey) {
      nodeMenuItems.push({ label: t('Xem trước dataset', 'Preview dataset'), icon: <TableIcon />, onClick: () => onPreviewDataset(datasetKey) })
    }
    if (!readOnly && !locks[lockKey('node', menuNodeId)]) {
      nodeMenuItems.push(
        {
          label: t('Đổi tên node', 'Rename node'),
          icon: <PencilIcon />,
          onClick: () =>
            setNodes((current) =>
              current.map((node) => (node.id === menuNodeId ? { ...node, data: { ...node.data, renameSignal: Date.now() } } : node)),
            ),
        },
        { label: t('Xóa node', 'Delete node'), icon: <TrashIcon />, destructive: true, onClick: () => deleteNode(menuNodeId) },
      )
    }
  }

  return (
    <div
      ref={wrapperRef}
      className={panKeyPressed ? 'ed-canvas panning' : 'ed-canvas'}
      onContextMenu={(event) => event.preventDefault()}
    >
      <ReactFlow
        nodes={displayNodes}
        edges={displayEdges}
        onNodesChange={guardedNodesChange}
        onEdgesChange={guardedEdgesChange}
        onConnect={readOnly ? undefined : onConnect}
        isValidConnection={isValidConnection}
        onConnectEnd={(_, state) => {
          if (rejection.current && state.toNode && state.isValid === false) onBlocked?.(rejection.current)
          rejection.current = null
        }}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        onInit={(instance) => {
          reactFlowInstance.current = instance
        }}
        onSelectionChange={({ nodes: selected, edges: selectedEdges }) => {
          if (armedRef.current && selected.length > 0 && selected[0].id !== armedRef.current) disarm()
          onSelectedNodeIdChange(selected.length === 1 ? selected[0].id : null)
          onSelectionTargetsChange([
            ...selected.map((node) => ({ kind: 'node' as const, id: node.id })),
            ...selectedEdges.map((edge) => ({ kind: 'edge' as const, id: edge.id })),
          ])
        }}
        onNodeDragStart={() => {
          disarm()
          if (!readOnly) pushHistory()
        }}
        onSelectionDragStart={() => !readOnly && pushHistory()}
        deleteKeyCode={null}
        panOnDrag={isMobile ? true : [1]}
        selectionOnDrag={!isMobile}
        selectionMode={SelectionMode.Partial}
        panActivationKeyCode="Space"
        nodeClickDistance={8}
        connectOnClick={false}
        nodeDragThreshold={4}
        onNodeClick={(event, node) => {
          closeMenu()
          if (event.shiftKey || event.metaKey || event.ctrlKey) return
          if (locksRef.current[lockKey('node', node.id)]) return
          if (inspectorOpen || armedRef.current === node.id) {
            disarm()
            onNodeOpen(node.id)
            return
          }
          armedRef.current = node.id
          setHint(node.id)
        }}
        onEdgeClick={closeMenu}
        onNodeContextMenu={onNodeContextMenu}
        onEdgeContextMenu={readOnly ? undefined : onEdgeContextMenu}
        onPaneContextMenu={(event) => {
          event.preventDefault()
          if (paneMenuItems.length === 0) closeMenu()
          else setContextMenu({ type: 'pane', x: event.clientX, y: event.clientY })
        }}
        onPaneClick={() => {
          closeMenu()
          disarm()
        }}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        connectionRadius={28}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} color="var(--line-2)" />
        <Controls showInteractive={false} />
        {!readOnly && (
          <Panel position="top-right">
            <div className="cv-actions">
              <HistoryMenu getVersions={historyVersions} onJump={jumpToVersion} />
              <Button variant="outline" size="sm" data-tour="auto-layout" disabled={nodes.length < 2} onClick={autoArrange} title={t('Sắp xếp tự động các node từ trái sang phải', 'Arrange nodes left to right')}>
                <LayoutIcon className="w-4 h-4" />
                {t('Tự căn chỉnh', 'Auto layout')}
              </Button>
            </div>
          </Panel>
        )}
        {nodes.length > 0 && (
          <CanvasHints panning={panKeyPressed} armed={armed} inspectorOpen={inspectorOpen} selectedCount={selectedCount} readOnly={readOnly} onClear={clearSelection} />
        )}
        <MiniMap pannable zoomable nodeStrokeWidth={2} nodeStrokeColor="var(--ink)" />
      </ReactFlow>

      {runChip}

      {nodes.length === 0 && (
        <div className="empty-canvas">
          <div className="card rise">
            <div className="empty-flow" aria-hidden="true">
              <span className="cat-tile" data-cat="IO">
                <CategoryIcon category="IO" className="w-5 h-5" />
              </span>
              <i />
              <span className="cat-tile" data-cat="Transform">
                <CategoryIcon category="Transform" className="w-5 h-5" />
              </span>
              <i />
              <span className="cat-tile" data-cat="IO">
                <CategoryIcon category="IO" className="w-5 h-5" />
              </span>
            </div>
            <h3>{readOnly ? t('Pipeline này đang trống', 'This pipeline is empty') : t('Bắt đầu thiết kế pipeline', 'Start your pipeline')}</h3>
            <p>
              {readOnly
                ? t('Các node do thành viên trong Workspace thêm vào sẽ hiển thị tại đây.', 'Nodes added by the workspace members will appear here.')
                : t('Kéo một node từ thư viện bên trái lên canvas và nối chúng lại để tạo luồng xử lý đầu tiên.', 'Drag a node from the library onto the canvas and connect it to build your first flow.')}
            </p>
            {!readOnly && (
              <span className="empty-hint">
                <kbd>/</kbd>
                {t('tìm kiếm node', 'search nodes')}
              </span>
            )}
          </div>
        </div>
      )}

      {contextMenu?.type === 'node' && nodeMenuItems.length > 0 && <ContextMenu x={contextMenu.x} y={contextMenu.y} onClose={closeMenu} items={nodeMenuItems} />}

      {contextMenu?.type === 'pane' && paneMenuItems.length > 0 && <ContextMenu x={contextMenu.x} y={contextMenu.y} onClose={closeMenu} items={paneMenuItems} />}

      {contextMenu?.type === 'edge' && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={closeMenu}
          items={[{ label: t('Xóa kết nối', 'Delete connection'), icon: <UnlinkIcon />, destructive: true, onClick: () => deleteEdge(contextMenu.id) }]}
        />
      )}
    </div>
  )
}
