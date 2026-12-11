import { CompareOp } from '../expression'
import { AggFn, BinOp, Node } from './ast'

interface Token {
  type: 'col' | 'str' | 'num' | 'id' | 'op'
  value: string
}

const TOKEN_SOURCE = String.raw`\s*(?:(\[[^\]]*\])|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\d+(?:\.\d+)?)|([A-Za-z_]\w*)|(>=|<=|==|!=|[+\-*/%<>().,]))`
const TOKEN_TYPES: Token['type'][] = ['col', 'str', 'num', 'id', 'op']
const AGG_FUNCTIONS = new Set<string>(['mean', 'sum', 'min', 'max', 'median', 'std', 'count', 'len', 'first', 'last'])
const COMPARE_OPERATORS = new Set<string>(['>', '>=', '<', '<=', '==', '!='])

function tokenize(text: string): Token[] | null {
  const source = text.trimEnd()
  const pattern = new RegExp(TOKEN_SOURCE, 'y')
  const tokens: Token[] = []
  let index = 0
  while (index < source.length) {
    pattern.lastIndex = index
    const match = pattern.exec(source)
    if (!match) return null
    const slot = match.slice(1).findIndex(Boolean)
    if (slot < 0) return null
    tokens.push({ type: TOKEN_TYPES[slot], value: match[slot + 1] })
    index = pattern.lastIndex
  }
  return tokens
}

function unquote(raw: string) {
  return raw.slice(1, -1).replace(/\\(["'\\])/g, '$1')
}

function parseTokens(tokens: Token[]): Node {
  let pos = 0

  function fail(): never {
    throw new SyntaxError('unsupported expression')
  }
  const isOp = (value: string) => tokens[pos]?.type === 'op' && tokens[pos].value === value
  const isWord = (value: string) => tokens[pos]?.type === 'id' && tokens[pos].value === value
  const expectOp = (value: string) => {
    if (!isOp(value)) fail()
    pos += 1
  }
  const expectId = () => {
    const token = tokens[pos]
    if (token?.type !== 'id') fail()
    pos += 1
    return token.value
  }

  const parseArgs = (): Node[] => {
    expectOp('(')
    const args: Node[] = []
    if (!isOp(')')) {
      args.push(parseOr())
      while (isOp(',')) {
        pos += 1
        args.push(parseOr())
      }
    }
    expectOp(')')
    return args
  }

  const parsePl = (): Node => {
    expectOp('.')
    const name = expectId()
    const args = parseArgs()
    if (name === 'lit' && args.length === 1) return args[0]
    if (name === 'when' && args.length === 1) return { k: 'when', branches: [], pending: args[0], otherwise: null }
    return fail()
  }

  const parsePrimary = (): Node => {
    const token = tokens[pos]
    if (!token) return fail()
    if (token.type === 'op' && token.value === '(') {
      pos += 1
      const inner = parseOr()
      expectOp(')')
      return inner
    }
    pos += 1
    if (token.type === 'col') {
      const name = token.value.slice(1, -1)
      return name === '' ? fail() : { k: 'col', name }
    }
    if (token.type === 'num') return { k: 'num', value: token.value }
    if (token.type === 'str') return { k: 'str', value: unquote(token.value) }
    if (token.type === 'id') {
      if (token.value === 'True') return { k: 'bool', value: true }
      if (token.value === 'False') return { k: 'bool', value: false }
      if (token.value === 'None') return { k: 'null' }
      if (token.value === 'pl') return parsePl()
    }
    return fail()
  }

  const applyMethod = (target: Node, name: string, args: Node[]): Node => {
    if (AGG_FUNCTIONS.has(name) && args.length === 0) return { k: 'agg', fn: name as AggFn, arg: target }
    if (target.k !== 'when' || args.length !== 1) return fail()
    if (name === 'then' && target.pending) {
      return { ...target, branches: [...target.branches, { cond: target.pending, then: args[0] }], pending: null }
    }
    if (name === 'when' && !target.pending && target.branches.length > 0 && !target.otherwise) return { ...target, pending: args[0] }
    if (name === 'otherwise' && !target.pending && target.branches.length > 0 && !target.otherwise) return { ...target, otherwise: args[0] }
    return fail()
  }

  const parsePostfix = (): Node => {
    let node = parsePrimary()
    while (isOp('.')) {
      pos += 1
      const name = expectId()
      node = applyMethod(node, name, parseArgs())
    }
    if (node.k === 'when' && (node.pending || node.branches.length === 0)) fail()
    return node
  }

  const parseUnary = (): Node => {
    if (isOp('-')) {
      pos += 1
      return { k: 'neg', arg: parseUnary() }
    }
    return parsePostfix()
  }

  const parseProduct = (): Node => {
    let left = parseUnary()
    while (isOp('*') || isOp('/') || isOp('%')) {
      const op = tokens[pos].value as BinOp
      pos += 1
      left = { k: 'bin', op, left, right: parseUnary() }
    }
    return left
  }

  const parseSum = (): Node => {
    let left = parseProduct()
    while (isOp('+') || isOp('-')) {
      const op = tokens[pos].value as BinOp
      pos += 1
      left = { k: 'bin', op, left, right: parseProduct() }
    }
    return left
  }

  const parseCompare = (): Node => {
    const first = parseSum()
    const operands = [first]
    const ops: CompareOp[] = []
    while (tokens[pos]?.type === 'op' && COMPARE_OPERATORS.has(tokens[pos].value)) {
      ops.push(tokens[pos].value as CompareOp)
      pos += 1
      operands.push(parseSum())
    }
    return ops.length === 0 ? first : { k: 'cmp', ops, operands }
  }

  const parseNot = (): Node => {
    if (isWord('not')) {
      pos += 1
      return { k: 'not', arg: parseNot() }
    }
    return parseCompare()
  }

  const parseAnd = (): Node => {
    const args = [parseNot()]
    while (isWord('and')) {
      pos += 1
      args.push(parseNot())
    }
    return args.length === 1 ? args[0] : { k: 'logic', op: 'and', args }
  }

  function parseOr(): Node {
    const args = [parseAnd()]
    while (isWord('or')) {
      pos += 1
      args.push(parseAnd())
    }
    return args.length === 1 ? args[0] : { k: 'logic', op: 'or', args }
  }

  const root = parseOr()
  if (pos !== tokens.length) fail()
  return root
}

/** Parses the bracketed display form (`[col] * 2`, see `toDisplay`) into a tree. */
export function parseDisplay(display: string): Node | null {
  if (display.trim() === '') return null
  const tokens = tokenize(display)
  if (!tokens || tokens.length === 0) return null
  try {
    return parseTokens(tokens)
  } catch {
    return null
  }
}
