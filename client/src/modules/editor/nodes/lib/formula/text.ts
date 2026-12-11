import { CompareOp } from '../expression'
import { AggFn, BinOp, Node, children, precedence } from './ast'
import { EMPTY, fits, normalize, Want } from './model'
import { withChild } from './path'

export const FUNCTIONS = ['sum', 'mean', 'min', 'max', 'median', 'std', 'count', 'len', 'first', 'last']
export const KEYWORDS = ['if', 'then', 'else', 'and', 'or', 'not', 'is', 'true', 'false', 'null', 'otherwise']

const TOKEN = /\s*(?:(\[[^\]]*\])|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\d+(?:\.\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|(>=|<=|==|!=|<>|[≥≤≠=<>+\-*/%×÷−()?]))/uy
const TYPES = ['col', 'str', 'num', 'id', 'op']
const COMPARE: Record<string, CompareOp> = { '=': '==', '==': '==', '!=': '!=', '<>': '!=', '≠': '!=', '>': '>', '>=': '>=', '≥': '>=', '<': '<', '<=': '<=', '≤': '<=' }
const SUMS: Record<string, BinOp> = { '+': '+', '-': '-', '−': '-' }
const PRODUCTS: Record<string, BinOp> = { '*': '*', '×': '*', '/': '/', '÷': '/', '%': '%' }

export interface TextError {
  at: number
  expected: string
}

export function parseText(source: string): { node: Node } | { error: TextError } {
  const tokens: { type: string; value: string; at: number }[] = []
  const text = source.trimEnd()
  let index = 0
  let pos = 0
  while (index < text.length) {
    TOKEN.lastIndex = index
    const match = TOKEN.exec(text)
    if (!match) return { error: { at: index, expected: '' } }
    const slot = match.slice(1).findIndex(Boolean)
    tokens.push({ type: TYPES[slot], value: match[slot + 1], at: TOKEN.lastIndex - match[slot + 1].length })
    index = TOKEN.lastIndex
  }
  if (tokens.length === 0) return { node: EMPTY }

  const peek = () => {
    const token = tokens[pos]
    return !token ? '' : token.type === 'id' ? token.value.toLowerCase() : token.type === 'op' ? token.value : ''
  }
  const fail = (expected: string): never => {
    throw { at: tokens[pos]?.at ?? text.length, expected }
  }
  const take = (value: string) => {
    if (peek() !== value) return false
    pos += 1
    return true
  }
  const need = (value: string) => {
    if (!take(value)) fail(value)
  }

  function or(): Node {
    const args = [and()]
    while (take('or')) args.push(and())
    return args.length === 1 ? args[0] : { k: 'logic', op: 'or', args }
  }
  function and(): Node {
    const args = [not()]
    while (take('and')) args.push(not())
    return args.length === 1 ? args[0] : { k: 'logic', op: 'and', args }
  }
  function not(): Node {
    return take('not') ? { k: 'not', arg: not() } : compare()
  }
  function compare(): Node {
    const left = sum()
    let op: CompareOp | undefined = COMPARE[peek()]
    if (op) pos += 1
    else if (take('is')) op = take('not') ? '!=' : '=='
    return op ? { k: 'cmp', ops: [op], operands: [left, sum()] } : left
  }
  function sum(): Node {
    let left = product()
    while (SUMS[peek()]) left = { k: 'bin', op: SUMS[tokens[pos++].value], left, right: product() }
    return left
  }
  function product(): Node {
    let left = unary()
    while (PRODUCTS[peek()]) left = { k: 'bin', op: PRODUCTS[tokens[pos++].value], left, right: unary() }
    return left
  }
  function unary(): Node {
    return take('-') || take('−') ? { k: 'neg', arg: unary() } : primary()
  }
  function primary(): Node {
    if (take('(')) {
      const inner = or()
      need(')')
      return inner
    }
    if (take('?')) return EMPTY
    if (take('if')) return when()
    const token = tokens[pos]
    const word = peek()
    if (!token || token.type === 'op' || (KEYWORDS.includes(word) && !['true', 'false', 'null'].includes(word))) return fail('value')
    pos += 1
    if (token.type === 'num') return { k: 'num', value: token.value }
    if (token.type === 'str') return { k: 'str', value: token.value.slice(1, -1).replace(/\\(["'\\])/g, '$1') }
    if (token.type === 'col') return { k: 'col', name: token.value.slice(1, -1) }
    if (word === 'true' || word === 'false') return { k: 'bool', value: word === 'true' }
    if (word === 'null') return { k: 'null' }
    if (!take('(')) return { k: 'col', name: token.value }
    const fn = word === 'avg' ? 'mean' : word
    if (!FUNCTIONS.includes(fn)) {
      pos -= 2
      return fail('function')
    }
    const arg = or()
    need(')')
    return { k: 'agg', fn: fn as AggFn, arg }
  }
  function when(): Node {
    const branches: { cond: Node; then: Node }[] = []
    let otherwise: Node | null = null
    for (;;) {
      const cond = or()
      need('then')
      branches.push({ cond, then: or() })
      if (!take('else') && !take('otherwise')) break
      if (take('if')) continue
      otherwise = or()
      break
    }
    return { k: 'when', branches, pending: null, otherwise }
  }

  try {
    const node = or()
    if (pos < tokens.length) fail('operator')
    return { node: normalize(node) }
  } catch (error) {
    return { error: error as TextError }
  }
}

function filled(node: Node): Node {
  if (node.k === 'empty') return { k: 'col', name: '_' }
  return children(node).reduce((result, child, index) => withChild(result, index, filled(child)), node)
}

export function textFits(node: Node, want: Want) {
  return node.k === 'empty' || fits(filled(node), want)
}

export function printText(node: Node, parent = 0): string {
  const level = precedence(node)
  let out: string
  switch (node.k) {
    case 'empty':
      return parent === 0 ? '' : '?'
    case 'col':
      return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(node.name) && !KEYWORDS.includes(node.name.toLowerCase()) ? node.name : `[${node.name}]`
    case 'num':
      return node.value || '?'
    case 'str':
      return JSON.stringify(node.value)
    case 'bool':
      return String(node.value)
    case 'null':
      return 'null'
    case 'neg':
      out = `-${printText(node.arg, 8)}`
      break
    case 'not':
      out = `not ${printText(node.arg, 4)}`
      break
    case 'bin':
      out = `${printText(node.left, level)} ${node.op} ${printText(node.right, level + 1)}`
      break
    case 'cmp':
      out = `${printText(node.operands[0], 5)} ${node.ops[0] === '==' ? '=' : node.ops[0]} ${printText(node.operands[1], 5)}`
      break
    case 'logic':
      out = node.args.map((arg) => printText(arg, level + 1)).join(` ${node.op} `)
      break
    case 'agg':
      return `${node.fn}(${printText(node.arg, 1)})`
    case 'when': {
      const lines = node.branches.map((branch) => `if ${printText(branch.cond, 1)} then ${printText(branch.then, 1)}`)
      out = lines.join('\nelse ') + (node.otherwise ? `\nelse ${printText(node.otherwise, 1)}` : '')
    }
  }
  return level < parent ? `(${out})` : out
}
