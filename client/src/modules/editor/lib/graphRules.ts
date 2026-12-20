import { NodeError } from '@/modules/runs/types'
import { tr } from '@/shared/lib/i18n'
import { isSourceType } from '../nodes/lib/source'
import { GraphSpec, NodeDescriptor } from '../types'

export interface Link {
  from: string
  to: string
  port?: string | null
}

export type ConnectionBlock = 'self' | 'cycle' | 'into-source' | 'input-full'

export function reaches(links: Link[], start: string, goal: string): boolean {
  const next = new Map<string, string[]>()
  for (const { from, to } of links) next.set(from, [...(next.get(from) ?? []), to])
  const seen = new Set<string>()
  const stack = [start]
  while (stack.length > 0) {
    const id = stack.pop() as string
    if (id === goal) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(next.get(id) ?? []))
  }
  return false
}

/** Why `link` may not be added to `existing`, or null when it is allowed. */
export function connectionBlock(link: Link, existing: Link[], targetType: string, descriptor: NodeDescriptor | undefined): ConnectionBlock | null {
  if (link.from === link.to) return 'self'
  if (isSourceType(targetType)) return 'into-source'
  if (reaches(existing, link.to, link.from)) return 'cycle'
  const incoming = existing.filter((item) => item.to === link.to)
  if (!descriptor?.fan_in) return incoming.length >= 1 ? 'input-full' : null
  if (descriptor.in_ports && incoming.some((item) => item.port === link.port)) return 'input-full'
  return incoming.length >= 2 ? 'input-full' : null
}

export function blockMessage(block: ConnectionBlock): string {
  switch (block) {
    case 'self':
      return tr('Không thể nối một node với chính nó', "A node can't connect to itself")
    case 'cycle':
      return tr('Không thể nối vì sẽ tạo vòng lặp (cycle)', 'Blocked: this connection would create a cycle')
    case 'into-source':
      return tr('Node Source không có đường vào', "Source nodes don't take an input")
    case 'input-full':
      return tr('Node này đã đủ đường vào, hãy xóa một kết nối trước', 'This node already has all the inputs it accepts. Delete a connection first')
  }
}

function cyclePath(links: Link[], start: string): string[] {
  const next = new Map<string, string[]>()
  for (const { from, to } of links) next.set(from, [...(next.get(from) ?? []), to])
  const parent = new Map<string, string>()
  const queue = [start]
  while (queue.length > 0) {
    const id = queue.shift() as string
    for (const target of next.get(id) ?? []) {
      if (target === start) {
        const path = [id]
        while (path[0] !== start) path.unshift(parent.get(path[0]) as string)
        return [...path, start]
      }
      if (!parent.has(target)) {
        parent.set(target, id)
        queue.push(target)
      }
    }
  }
  return [start]
}

/** Problems that are certain from the graph shape alone, so Run can be blocked without asking the engine. */
export function structuralIssues(spec: GraphSpec, descriptorOf: (type: string) => NodeDescriptor | undefined): NodeError[] {
  if (spec.nodes.length === 0) return []
  const errors: NodeError[] = []
  const add = (node: GraphSpec['nodes'][number] | null, message: string) => errors.push({ node_id: node?.id ?? null, node_type: node?.type ?? null, message })
  const links = spec.connections.map((c) => ({ from: c.from, to: c.to }))
  const byId = new Map(spec.nodes.map((node) => [node.id, node]))

  if (!spec.nodes.some((node) => isSourceType(node.type))) add(null, tr('Pipeline cần ít nhất một node Source', 'The pipeline needs at least one Source node'))

  for (const node of spec.nodes) {
    if (links.some((l) => l.from === node.id && reaches(links, l.to, node.id))) {
      const path = cyclePath(links, node.id).map((id) => byId.get(id)?.name ?? id).join(' → ')
      add(node, tr(`Node nằm trong vòng lặp (cycle): ${path}`, `Node is part of a cycle: ${path}`))
      continue
    }
    const incoming = links.filter((l) => l.to === node.id).length
    if (isSourceType(node.type)) {
      if (incoming > 0) add(node, tr('Node Source không được có đường vào', 'A Source node cannot have an input'))
      continue
    }
    const wanted = descriptorOf(node.type)?.fan_in ? 2 : 1
    if (incoming === 0) add(node, tr('Node chưa có đường vào', 'This node has no input'))
    else if (incoming !== wanted) add(node, tr(`Node cần đúng ${wanted} đường vào, hiện có ${incoming}`, `This node needs exactly ${wanted} input${wanted > 1 ? 's' : ''}, it has ${incoming}`))
  }
  return errors
}
