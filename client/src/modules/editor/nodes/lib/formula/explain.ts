import { tr } from '@/shared/lib/i18n'
import { COMPARE_LABELS, CompareOp } from '../expression'
import { ATOM, AggFn, BinOp, Node, precedence } from './ast'
import { parseDisplay } from './parse'

type Style = 'math' | 'words'

export interface Explanation {
  math: string
  sentence: string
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
    case 'empty':
      return '…'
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
      const texts = node.operands.map((item) => operand(item, parent, true, style))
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
  const root = parseDisplay(display)
  if (!root) return null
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
