import { describe, expect, it } from 'vitest'
import { GraphNode, GraphSpec } from '../types'
import { describeChange } from './historyDiff'

const t = (_vi: string, en: string) => en

function node(id: string, overrides: Partial<GraphNode> = {}): GraphNode {
  return { id, type: 'filter', name: id.toUpperCase(), params: {}, position: { x: 0, y: 0 }, ...overrides }
}

function spec(nodes: GraphNode[], connections: GraphSpec['connections'] = []): GraphSpec {
  return { name: 'p', nodes, connections }
}

describe('describeChange', () => {
  it('UI-01 describes added and removed nodes', () => {
    expect(describeChange(spec([]), spec([node('a')]), t)).toBe('Add node “A”')
    expect(describeChange(spec([node('a'), node('b')]), spec([]), t)).toBe('Delete 2 nodes')
  })

  it('UI-02 describes connections', () => {
    const nodes = [node('a'), node('b')]
    expect(describeChange(spec(nodes), spec(nodes, [{ from: 'a', to: 'b' }]), t)).toBe('Connect “A” → “B”')
    expect(describeChange(spec(nodes, [{ from: 'a', to: 'b' }]), spec(nodes), t)).toBe('Remove connection “A” → “B”')
  })

  it('UI-03 describes renames, param edits and moves in that priority', () => {
    expect(describeChange(spec([node('a')]), spec([node('a', { name: 'Z' })]), t)).toBe('Rename “A” → “Z”')
    expect(describeChange(spec([node('a')]), spec([node('a', { params: { x: 1 } })]), t)).toBe('Edit “A”')
    expect(describeChange(spec([node('a')]), spec([node('a', { position: { x: 5, y: 0 } })]), t)).toBe('Move “A”')
  })

  it('UI-04 falls back when nothing differs', () => {
    expect(describeChange(spec([node('a')]), spec([node('a')]), t)).toBe('Change')
  })
})
