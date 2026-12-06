export interface LayoutNode {
  id: string
  x: number
  y: number
}

export interface LayoutEdge {
  source: string
  target: string
}

export interface LayoutOptions {
  columnGap: number
  rowGap: number
  componentGap: number
}

const SWEEPS = 4

export function autoLayout(nodes: LayoutNode[], edges: LayoutEdge[], options: LayoutOptions): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>()
  if (nodes.length === 0) return result

  const byId = new Map(nodes.map((node) => [node.id, node]))
  const valid = edges.filter((edge) => byId.has(edge.source) && byId.has(edge.target) && edge.source !== edge.target)
  const incoming = new Map<string, string[]>()
  const outgoing = new Map<string, string[]>()
  const neighbours = new Map<string, string[]>()
  for (const node of nodes) {
    incoming.set(node.id, [])
    outgoing.set(node.id, [])
    neighbours.set(node.id, [])
  }
  for (const edge of valid) {
    outgoing.get(edge.source)!.push(edge.target)
    incoming.get(edge.target)!.push(edge.source)
    neighbours.get(edge.source)!.push(edge.target)
    neighbours.get(edge.target)!.push(edge.source)
  }

  const originX = Math.min(...nodes.map((node) => node.x))
  const originY = Math.min(...nodes.map((node) => node.y))

  const seen = new Set<string>()
  const components: string[][] = []
  for (const node of nodes) {
    if (seen.has(node.id)) continue
    const group: string[] = []
    const stack = [node.id]
    seen.add(node.id)
    while (stack.length > 0) {
      const id = stack.pop()!
      group.push(id)
      for (const next of neighbours.get(id)!) {
        if (seen.has(next)) continue
        seen.add(next)
        stack.push(next)
      }
    }
    components.push(group)
  }
  components.sort((a, b) => Math.min(...a.map((id) => byId.get(id)!.y)) - Math.min(...b.map((id) => byId.get(id)!.y)))

  let offsetY = originY
  for (const group of components) {
    const members = new Set(group)
    const layer = new Map<string, number>(group.map((id) => [id, 0]))
    for (let pass = 0; pass < group.length; pass++) {
      let changed = false
      for (const edge of valid) {
        if (!members.has(edge.source)) continue
        const next = layer.get(edge.source)! + 1
        if (next > layer.get(edge.target)! && next < group.length) {
          layer.set(edge.target, next)
          changed = true
        }
      }
      if (!changed) break
    }

    const columns: string[][] = []
    for (const id of [...group].sort((a, b) => byId.get(a)!.y - byId.get(b)!.y)) {
      const index = layer.get(id)!
      ;(columns[index] ??= []).push(id)
    }
    for (let i = 0; i < columns.length; i++) columns[i] ??= []

    const rank = new Map<string, number>()
    const reindex = () => columns.forEach((column) => column.forEach((id, i) => rank.set(id, i)))
    reindex()

    function sweep(column: string[], links: Map<string, string[]>) {
      const score = new Map<string, number>()
      for (const id of column) {
        const linked = links.get(id)!.filter((other) => members.has(other))
        score.set(id, linked.length > 0 ? linked.reduce((sum, other) => sum + rank.get(other)!, 0) / linked.length : rank.get(id)!)
      }
      column.sort((a, b) => score.get(a)! - score.get(b)! || rank.get(a)! - rank.get(b)!)
      column.forEach((id, i) => rank.set(id, i))
    }

    for (let round = 0; round < SWEEPS; round++) {
      for (let i = 1; i < columns.length; i++) sweep(columns[i], incoming)
      for (let i = columns.length - 2; i >= 0; i--) sweep(columns[i], outgoing)
    }

    const tallest = Math.max(...columns.map((column) => column.length))
    columns.forEach((column, index) => {
      const shift = ((tallest - column.length) * options.rowGap) / 2
      column.forEach((id, row) => {
        result.set(id, { x: originX + index * options.columnGap, y: offsetY + shift + row * options.rowGap })
      })
    })
    offsetY += tallest * options.rowGap + options.componentGap
  }

  return result
}
