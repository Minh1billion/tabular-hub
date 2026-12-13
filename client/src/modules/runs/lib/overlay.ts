import { GraphConnection, GraphNode, GraphSpec } from '@/modules/editor/types'
import { NodeRunStatus } from './progress'

export interface NodeRunInfo {
  status: NodeRunStatus
  processed?: number
  total?: number
  stale?: boolean
}

export type RunPhase = 'queued' | 'running' | 'completed' | 'failed' | 'stopped'

export interface RunOverlaySummary {
  phase: RunPhase
  done: number
  total: number
  stale: boolean
}

export interface RunOverlay {
  nodes: Record<string, NodeRunInfo>
  summary: RunOverlaySummary | null
}

export const EMPTY_OVERLAY: RunOverlay = { nodes: {}, summary: null }

function nodeSignature(node: GraphNode) {
  return JSON.stringify([node.type, node.params])
}

function linkKey(link: GraphConnection) {
  return `${link.from}>${link.to}:${link.on ?? ''}:${link.into ?? ''}`
}

export function staleNodeIds(baseline: GraphSpec, current: GraphSpec): Set<string> {
  const before = new Map(baseline.nodes.map((node) => [node.id, nodeSignature(node)]))
  const stale = new Set<string>()
  for (const node of current.nodes) {
    if (before.get(node.id) !== nodeSignature(node)) stale.add(node.id)
  }

  const oldLinks = new Map(baseline.connections.map((link) => [linkKey(link), link]))
  const newLinks = new Map(current.connections.map((link) => [linkKey(link), link]))
  for (const [key, link] of newLinks) if (!oldLinks.has(key)) stale.add(link.to)
  for (const [key, link] of oldLinks) if (!newLinks.has(key)) stale.add(link.to)

  const next = new Map<string, string[]>()
  for (const link of current.connections) next.set(link.from, [...(next.get(link.from) ?? []), link.to])
  const queue = [...stale]
  while (queue.length > 0) {
    const id = queue.pop() as string
    for (const target of next.get(id) ?? []) {
      if (stale.has(target)) continue
      stale.add(target)
      queue.push(target)
    }
  }
  return stale
}
