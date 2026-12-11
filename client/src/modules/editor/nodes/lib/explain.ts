import { tr } from '@/shared/lib/i18n'
import { COMPARE_LABELS, CompareOp } from './expression'

type BinOp = '+' | '-' | '*' | '/' | '%'
type AggFn = 'mean' | 'sum' | 'min' | 'max' | 'median' | 'std' | 'count' | 'len' | 'first' | 'last'

type Node =
  | { k: 'col'; name: string }
  | { k: 'num'; value: string }
  | { k: 'str'; value: string }
  | { k: 'bool'; value: boolean }
  | { k: 'null' }
  | { k: 'neg'; arg: Node }
  | { k: 'not'; arg: Node }
  | { k: 'bin'; op: BinOp; left: Node; right: Node }
  | { k: 'cmp'; ops: CompareOp[]; operands: Node[] }
  | { k: 'logic'; op: 'and' | 'or'; args: Node[] }
  | { k: 'agg'; fn: AggFn; arg: Node }
  | { k: 'when'; branches: { cond: Node; then: Node }[]; pending: Node | null; otherwise: Node | null }

interface Token {
  type: 'col' | 'str' | 'num' | 'id' | 'op'
  value: string
}

type Style = 'math' | 'words'

export interface Explanation {
  math: string
  sentence: string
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

function parse(tokens: Token[]): Node {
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

const ATOM = 8

function precedence(node: Node): number {
  switch (node.k) {
    case 'when':
      return 0
    case 'logic':
      return node.op === 'or' ? 1 : 2
    case 'not':
      return 3
    case 'cmp':
      return 4
    case 'bin':
      return node.op === '+' || node.op === '-' ? 5 : 6
    case 'neg':
      return 7
    default:
      return ATOM
  }
}

function columnName(name: string) {
  return /^[\p{L}\p{N}_]+$/u.test(name) ? name : `“${name}”`
}

function operand(node: Node, parent: number, right: boolean, style: Style) {
  const text = render(node, style)
  const child = precedence(node)
  return child < parent || (right && child === parent) ? `(${text})` : text
}

function binaryWord(op: BinOp) {
  switch (op) {
    case '+':
      return tr('cộng', 'plus')
    case '-':
      return tr('trừ', 'minus')
    case '*':
      return tr('nhân', 'times')
    case '/':
      return tr('chia', 'divided by')
    default:
      return tr('chia lấy dư cho', 'modulo')
  }
}

function binarySymbol(op: BinOp) {
  switch (op) {
    case '-':
      return '−'
    case '*':
      return '×'
    case '/':
      return '÷'
    case '%':
      return 'mod'
    default:
      return op
  }
}

function compareWord(op: CompareOp) {
  switch (op) {
    case '>':
      return tr('lớn hơn', 'is greater than')
    case '>=':
      return tr('lớn hơn hoặc bằng', 'is at least')
    case '<':
      return tr('nhỏ hơn', 'is less than')
    case '<=':
      return tr('nhỏ hơn hoặc bằng', 'is at most')
    case '==':
      return tr('bằng', 'equals')
    default:
      return tr('khác', 'is not')
  }
}

function aggregateWord(fn: AggFn) {
  switch (fn) {
    case 'mean':
      return tr('trung bình', 'mean')
    case 'sum':
      return tr('tổng', 'sum')
    case 'min':
      return tr('giá trị nhỏ nhất', 'minimum')
    case 'max':
      return tr('giá trị lớn nhất', 'maximum')
    case 'median':
      return tr('trung vị', 'median')
    case 'std':
      return tr('độ lệch chuẩn', 'standard deviation')
    case 'count':
      return tr('số giá trị khác rỗng', 'count')
    case 'len':
      return tr('số dòng', 'row count')
    case 'first':
      return tr('giá trị đầu tiên', 'first value')
    default:
      return tr('giá trị cuối cùng', 'last value')
  }
}

function renderWhen(node: Extract<Node, { k: 'when' }>, style: Style) {
  const parts = node.branches.map((branch, index) => {
    const lead = index === 0 ? tr('nếu', 'if') : tr('nếu', 'else if')
    return `${lead} ${render(branch.cond, style)} ${tr('thì', 'then')} ${render(branch.then, style)}`
  })
  if (node.otherwise) parts.push(`${tr('còn lại', 'otherwise')} ${render(node.otherwise, style)}`)
  return parts.join(', ')
}

function render(node: Node, style: Style): string {
  switch (node.k) {
    case 'col':
      return columnName(node.name)
    case 'num':
      return node.value
    case 'str':
      return `“${node.value}”`
    case 'bool':
      return node.value ? tr('đúng', 'true') : tr('sai', 'false')
    case 'null':
      return 'null'
    case 'neg':
      return `−${operand(node.arg, ATOM, false, style)}`
    case 'not':
      return `${style === 'math' ? tr('không', 'not') : tr('không phải', 'not')} ${operand(node.arg, ATOM, false, style)}`
    case 'bin': {
      const parent = precedence(node)
      const symbol = style === 'math' ? binarySymbol(node.op) : binaryWord(node.op)
      return `${operand(node.left, parent, false, style)} ${symbol} ${operand(node.right, parent, true, style)}`
    }
    case 'cmp': {
      const parent = precedence(node)
      const texts = node.operands.map((item, index) => operand(item, parent, index > 0, style))
      if (style === 'math') {
        return texts.map((text, index) => (index === 0 ? text : `${COMPARE_LABELS[node.ops[index - 1]]} ${text}`)).join(' ')
      }
      return node.ops.map((op, index) => `${texts[index]} ${compareWord(op)} ${texts[index + 1]}`).join(` ${tr('và', 'and')} `)
    }
    case 'logic': {
      const parent = precedence(node)
      const joiner = node.op === 'and' ? tr('và', 'and') : tr('hoặc', 'or')
      return node.args.map((item, index) => operand(item, parent, index > 0, style)).join(` ${joiner} `)
    }
    case 'agg':
      return style === 'math'
        ? `${node.fn}(${render(node.arg, style)})`
        : `${aggregateWord(node.fn)} ${tr('của', 'of')} ${operand(node.arg, ATOM, false, style)}`
    case 'when':
      return renderWhen(node, style)
  }
}

function isCondition(node: Node) {
  return node.k === 'cmp' || node.k === 'logic' || node.k === 'not' || node.k === 'bool' || node.k === 'col'
}

export function explainExpression(display: string, nodeType: string): Explanation | null {
  if (display.trim() === '') return null
  const tokens = tokenize(display)
  if (!tokens || tokens.length === 0) return null
  let root: Node
  try {
    root = parse(tokens)
  } catch {
    return null
  }
  const math = render(root, 'math')
  const body = render(root, 'words')
  let sentence = body
  if (nodeType === 'filter' && isCondition(root)) {
    sentence = tr(`Giữ các dòng thỏa ${body}.`, `Keeps rows where ${body}.`)
  } else if (nodeType === 'derive') {
    sentence =
      root.k === 'when'
        ? tr(`Tạo cột mới: ${body}.`, `Adds a column: ${body}.`)
        : tr(`Tạo cột mới bằng ${body}.`, `Adds a column equal to ${body}.`)
  }
  return { math, sentence }
}
