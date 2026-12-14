import { GraphConnection, NodeSchema } from '../../types'

export function isSourceType(type: string): boolean {
  return type.startsWith('fetch_')
}

export function blockedNodes(connections: GraphConnection[], failing: Iterable<string>): Set<string> {
  const next = new Map<string, string[]>()
  for (const { from, to } of connections) next.set(from, [...(next.get(from) ?? []), to])
  const blocked = new Set<string>()
  const queue = [...failing]
  while (queue.length > 0) {
    const id = queue.pop() as string
    for (const target of next.get(id) ?? []) {
      if (blocked.has(target)) continue
      blocked.add(target)
      queue.push(target)
    }
  }
  return blocked
}

export function inputsReady(schema: NodeSchema | undefined, inPorts: string[] | null | undefined): boolean {
  if (!schema) return false
  const slots = Object.keys(schema.inputs).length
  return slots > 0 && slots >= (inPorts?.length ?? 1)
}
