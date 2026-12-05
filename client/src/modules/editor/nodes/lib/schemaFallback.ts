import { GraphSpec, NodeSchema, SchemaColumn } from '../../types'

export interface ResolvedSchema {
  schema: NodeSchema | undefined
  approximate: boolean
}

function expectedSlots(inPorts: string[] | null | undefined) {
  return inPorts ? inPorts.length : 1
}

function nearestOutput(
  spec: GraphSpec,
  start: string,
  schemas: Record<string, NodeSchema>,
): SchemaColumn[] | null {
  const seen = new Set<string>()
  let current: string | undefined = start
  while (current && !seen.has(current)) {
    seen.add(current)
    const output: SchemaColumn[] | null | undefined = schemas[current]?.output
    if (output) return output
    const incoming = spec.connections.filter((connection) => connection.to === current)
    current = incoming.length === 1 ? incoming[0].from : undefined
  }
  return null
}

export function resolveNodeSchema(
  spec: GraphSpec | null,
  nodeId: string,
  schemas: Record<string, NodeSchema> | undefined,
  inPorts: string[] | null | undefined,
  fanIn: boolean,
): ResolvedSchema {
  const own = schemas?.[nodeId]
  if (!spec || !schemas) return { schema: own, approximate: false }
  if (own && Object.keys(own.inputs).length >= expectedSlots(inPorts)) return { schema: own, approximate: false }

  const inputs: Record<string, SchemaColumn[]> = { ...(own?.inputs ?? {}) }
  let added = false

  for (const connection of spec.connections.filter((item) => item.to === nodeId)) {
    const slot = fanIn ? (inPorts ? connection.into : connection.from) : 'in'
    if (!slot || slot in inputs) continue
    const columns = nearestOutput(spec, connection.from, schemas)
    if (!columns) continue
    inputs[slot] = columns
    added = true
  }

  if (!added) return { schema: own, approximate: false }
  return { schema: { inputs, output: own?.output ?? null }, approximate: true }
}
