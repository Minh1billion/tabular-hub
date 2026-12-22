import { describe, expect, it } from 'vitest'
import { connectionBlock, structuralIssues } from './graphRules'
import { GraphSpec, NodeDescriptor } from '../types'

const node = (id: string, type: string) => ({ id, type, name: id, params: {}, position: { x: 0, y: 0 } })
const spec = (nodes: GraphSpec['nodes'], pairs: [string, string][]): GraphSpec => ({ name: 't', nodes, connections: pairs.map(([from, to]) => ({ from, to })) })
const join = { type: 'join', fan_in: true, in_ports: ['left', 'right'] } as unknown as NodeDescriptor
const of = (type: string) => (type === 'join' ? join : undefined)

describe('connectionBlock', () => {
  const chain = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]
  it('UI-23 blocks self, cycle and inputs into a Source', () => {
    expect(connectionBlock({ from: 'a', to: 'a' }, [], 'filter', undefined)).toBe('self')
    expect(connectionBlock({ from: 'c', to: 'a' }, chain, 'fetch_internal', undefined)).toBe('into-source')
    expect(connectionBlock({ from: 'c', to: 'b' }, chain, 'filter', undefined)).toBe('cycle')
  })
  it('UI-24 limits inputs by node kind and allows branching', () => {
    expect(connectionBlock({ from: 'x', to: 'c' }, chain, 'sort', undefined)).toBe('input-full')
    expect(connectionBlock({ from: 'a', to: 'z' }, chain, 'sort', undefined)).toBeNull()
    expect(connectionBlock({ from: 'x', to: 'j', port: 'left' }, [{ from: 'a', to: 'j', port: 'left' }], 'join', join)).toBe('input-full')
    expect(connectionBlock({ from: 'x', to: 'j', port: 'right' }, [{ from: 'a', to: 'j', port: 'left' }], 'join', join)).toBeNull()
  })
})

describe('structuralIssues', () => {
  it('UI-25 reports a cycle instead of a missing entry node', () => {
    const issues = structuralIssues(spec([node('s', 'fetch_internal'), node('f', 'filter'), node('m', 'fill_mean')], [['s', 'f'], ['f', 'm'], ['m', 's']]), of)
    expect(issues.some((i) => /cycle/i.test(i.message))).toBe(true)
    expect(issues.some((i) => /entry|Source node/i.test(i.message) && i.node_id === null)).toBe(false)
  })
  it('UI-26 requires a Source, inputs and exactly two inputs for Join', () => {
    expect(structuralIssues(spec([node('f', 'filter')], []), of).length).toBeGreaterThan(1)
    const lone = structuralIssues(spec([node('a', 'fetch_internal'), node('j', 'join')], [['a', 'j']]), of)
    expect(lone.map((i) => i.node_id)).toEqual(['j'])
  })
  it('UI-27 accepts a valid pipeline and an empty canvas', () => {
    expect(structuralIssues(spec([node('a', 'fetch_internal'), node('f', 'filter')], [['a', 'f']]), of)).toEqual([])
    expect(structuralIssues(spec([], []), of)).toEqual([])
  })
})
