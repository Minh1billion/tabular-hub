import { SchemaColumn } from '../../../types'
import { NUMBER_PATTERN, toDisplay } from '../expression'
import { Kind, Node, anyNode } from './ast'
import { parseDisplay } from './parse'
import { toEngine } from './serialize'

export type Want = 'value' | 'cond'

export const EMPTY: Node = { k: 'empty' }

/** Kinds the builder can place in a slot, in menu order. */
export const VALUE_KINDS: Kind[] = ['col', 'num', 'str', 'bool', 'bin', 'when', 'agg', 'cmp', 'logic', 'not']
export const COND_KINDS: Kind[] = ['cmp', 'logic', 'not', 'col', 'bool']

export function makeNode(kind: Kind, previous?: Node): Node {
  const filled = previous && previous.k !== 'empty' ? previous : EMPTY
  const isCond = ['cmp', 'logic', 'not'].includes(filled.k)
  const wrap = COND_KINDS.includes(filled.k) ? filled : EMPTY
  const operand = isCond ? EMPTY : filled
  const numeric = ['col', 'num', 'bin', 'agg', 'when'].includes(filled.k) ? filled : EMPTY
  switch (kind) {
    case 'col':
      return { k: 'col', name: '' }
    case 'num':
      return { k: 'num', value: '' }
    case 'str':
      return { k: 'str', value: '' }
    case 'bool':
      return { k: 'bool', value: true }
    case 'null':
      return { k: 'null' }
    case 'bin':
      return { k: 'bin', op: '*', left: numeric, right: EMPTY }
    case 'when':
      return { k: 'when', branches: [{ cond: isCond ? filled : EMPTY, then: operand }], pending: null, otherwise: EMPTY }
    case 'agg':
      return { k: 'agg', fn: 'sum', arg: filled.k === 'col' || filled.k === 'bin' ? filled : EMPTY }
    case 'cmp':
      return { k: 'cmp', ops: ['=='], operands: [operand, EMPTY] }
    case 'logic':
      return { k: 'logic', op: 'and', args: [wrap, EMPTY] }
    case 'not':
      return { k: 'not', arg: wrap }
    default:
      return EMPTY
  }
}

/** Rewrites shapes the builder has no block for into equivalent ones it has. */
export function normalize(node: Node): Node {
  switch (node.k) {
    case 'neg': {
      const arg = normalize(node.arg)
      if (arg.k === 'num') return { k: 'num', value: arg.value.startsWith('-') ? arg.value.slice(1) : `-${arg.value}` }
      return { k: 'bin', op: '*', left: { k: 'num', value: '-1' }, right: arg }
    }
    case 'not':
      return { ...node, arg: normalize(node.arg) }
    case 'bin':
      return { ...node, left: normalize(node.left), right: normalize(node.right) }
    case 'logic':
      return { ...node, args: node.args.map(normalize) }
    case 'agg':
      return { ...node, arg: normalize(node.arg) }
    case 'cmp': {
      const operands = node.operands.map(normalize)
      if (node.ops.length === 1) return { ...node, operands }
      return {
        k: 'logic',
        op: 'and',
        args: node.ops.map((op, index) => ({ k: 'cmp', ops: [op], operands: [operands[index], operands[index + 1]] })),
      }
    }
    case 'when':
      return {
        ...node,
        branches: node.branches.map((branch) => ({ cond: normalize(branch.cond), then: normalize(branch.then) })),
        otherwise: node.otherwise && normalize(node.otherwise),
      }
    default:
      return node
  }
}

export function fits(node: Node, want: Want): boolean {
  switch (node.k) {
    case 'col':
    case 'bool':
      return true
    case 'cmp':
      return node.ops.length === 1 && node.operands.every((item) => fits(item, 'value'))
    case 'logic':
      return node.args.length > 0 && node.args.every((item) => fits(item, 'cond'))
    case 'not':
      return fits(node.arg, 'cond')
    case 'num':
    case 'str':
    case 'null':
      return want === 'value'
    case 'bin':
      return want === 'value' && fits(node.left, 'value') && fits(node.right, 'value')
    case 'agg':
      return want === 'value' && (node.arg.k === 'col' || node.arg.k === 'bin') && fits(node.arg, 'value')
    case 'when':
      return (
        want === 'value' &&
        node.pending === null &&
        node.branches.length > 0 &&
        node.branches.every((branch) => fits(branch.cond, 'cond') && fits(branch.then, 'value')) &&
        (node.otherwise === null || fits(node.otherwise, 'value'))
      )
    default:
      return false
  }
}

export type Loaded = { model: Node } | { unsupported: string }

/** Reads a stored engine string into the builder, or says it cannot be drawn as blocks. */
export function load(stored: string, want: Want): Loaded {
  if (stored.trim() === '') return { model: EMPTY }
  const display = toDisplay(stored)
  const parsed = parseDisplay(display)
  const model = parsed && normalize(parsed)
  return model && fits(model, want) ? { model } : { unsupported: display }
}

/** The string to store: empty while the formula is incomplete. */
export function toStored(model: Node): string {
  return toEngine(model) ?? ''
}

export function firstProblem(model: Node, columns: SchemaColumn[]): { kind: 'column'; name: string } | { kind: 'number' } | null {
  const known = new Set(columns.map((column) => column.name))
  let problem: ReturnType<typeof firstProblem> = null
  anyNode(model, (item) => {
    if (item.k === 'num' && item.value.trim() !== '' && !NUMBER_PATTERN.test(item.value.trim())) problem ??= { kind: 'number' }
    if (item.k === 'col' && item.name !== '' && columns.length > 0 && !known.has(item.name)) problem ??= { kind: 'column', name: item.name }
    return false
  })
  return problem
}
