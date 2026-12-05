import { NodeError } from '@/modules/runs/types'
import { GraphNode, GraphSpec } from '../types'
import { ErrorText, describeError } from './errors'

export interface NodeIssue {
  node: GraphNode
  messages: ErrorText[]
  causes: GraphNode[]
}

export interface ErrorGroups {
  pipeline: ErrorText[]
  primary: NodeIssue[]
  cascaded: NodeIssue[]
  problemCount: number
}

function unique(messages: ErrorText[]) {
  const seen = new Set<string>()
  return messages.filter((message) => {
    const key = `${message.summary}\n${message.details}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function ancestorsOf(spec: GraphSpec, id: string) {
  const found = new Set<string>()
  const queue = [id]
  while (queue.length > 0) {
    const current = queue.pop() as string
    for (const connection of spec.connections) {
      if (connection.to === current && !found.has(connection.from)) {
        found.add(connection.from)
        queue.push(connection.from)
      }
    }
  }
  return found
}

export function groupErrors(spec: GraphSpec, errors: NodeError[]): ErrorGroups {
  const known = new Set(spec.nodes.map((node) => node.id))
  const pipeline: ErrorText[] = []
  const byNode = new Map<string, ErrorText[]>()

  for (const error of errors) {
    const text = describeError(error.message)
    if (error.node_id && known.has(error.node_id)) byNode.set(error.node_id, [...(byNode.get(error.node_id) ?? []), text])
    else pipeline.push(text)
  }

  const erroredIds = new Set(byNode.keys())
  const candidates = new Set<string>()
  for (const [id, messages] of byNode) {
    const downstreamOnly = messages.every((message) => message.cascade)
    if (downstreamOnly && [...ancestorsOf(spec, id)].some((ancestor) => erroredIds.has(ancestor))) candidates.add(id)
  }

  const primary: NodeIssue[] = []
  const cascaded: NodeIssue[] = []
  for (const node of spec.nodes) {
    const messages = byNode.get(node.id)
    if (!messages) continue
    const issue: NodeIssue = { node, messages: unique(messages), causes: [] }
    if (candidates.has(node.id)) {
      const roots = [...ancestorsOf(spec, node.id)].filter((ancestor) => erroredIds.has(ancestor) && !candidates.has(ancestor))
      issue.causes = spec.nodes.filter((item) => roots.includes(item.id))
      if (issue.causes.length > 0) {
        cascaded.push(issue)
        continue
      }
    }
    primary.push(issue)
  }

  const uniquePipeline = unique(pipeline)
  return {
    pipeline: uniquePipeline,
    primary,
    cascaded,
    problemCount: uniquePipeline.length + primary.reduce((total, issue) => total + issue.messages.length, 0),
  }
}
