import { tr } from '@/shared/lib/i18n'
import { SchemaColumn } from '../../types'
import { valueKind } from './params'

export type CompareOp = '>' | '>=' | '<' | '<=' | '==' | '!='
export type ArithOp = '+' | '-' | '*' | '/'
export type Join = 'and' | 'or'

export interface Condition {
  column: string
  op: CompareOp
  value: string
}

export interface FilterModel {
  join: Join
  rows: Condition[]
}

export interface Operand {
  kind: 'column' | 'number'
  value: string
}

export interface ArithmeticModel {
  left: Operand
  op: ArithOp
  right: Operand
}

export const COMPARE_LABELS: Record<CompareOp, string> = { '>': '>', '>=': '≥', '<': '<', '<=': '≤', '==': '=', '!=': '≠' }
export const ARITH_LABELS: Record<ArithOp, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' }
export const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/

const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/
const STRING_LITERAL = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g
const NAME_SRC = String.raw`[A-Za-z_][A-Za-z0-9_]*`
const PL_COL_SRC = String.raw`pl\.col\(\s*"((?:[^"\\]|\\.)*)"\s*\)`
const NUMBER_SRC = String.raw`-?\d+(?:\.\d+)?`
const OPERAND_SRC = `(?:df\\.(${NAME_SRC})|${PL_COL_SRC}|(${NUMBER_SRC}))`

const CONDITION = new RegExp(
  `^(?:df\\.(${NAME_SRC})|${PL_COL_SRC})\\s*(>=|<=|==|!=|>|<)\\s*(?:(${NUMBER_SRC})|"((?:[^"\\\\]|\\\\.)*)"|'((?:[^'\\\\]|\\\\.)*)'|(True|False))$`,
)
const ARITHMETIC = new RegExp(`^\\s*${OPERAND_SRC}\\s*([+\\-*/])\\s*${OPERAND_SRC}\\s*$`)
const SPLITTER = new RegExp(
  [
    String.raw`pl\.col\(\s*"(?:[^"\\]|\\.)*"\s*\)`,
    String.raw`"(?:[^"\\]|\\.)*"`,
    String.raw`'(?:[^'\\]|\\.)*'`,
    String.raw`\s+(and|or)\s+`,
    String.raw`[()]`,
  ].join('|'),
  'gi',
)

export function reference(name: string) {
  return SAFE_NAME.test(name) ? `df.${name}` : `pl.col("${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`
}

function unescape(text: string) {
  return text.replace(/\\(["'\\])/g, '$1')
}

export function toDisplay(text: string) {
  return text.replace(
    new RegExp(`${PL_COL_SRC}|pl\\.col\\(\\s*'((?:[^'\\\\]|\\\\.)*)'\\s*\\)|"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\\bdf\\.(${NAME_SRC})`, 'g'),
    (match, doubleQuoted, singleQuoted, bare) => {
      const name = doubleQuoted ?? singleQuoted ?? bare
      return name === undefined ? match : `[${unescape(name)}]`
    },
  )
}

export function fromDisplay(text: string) {
  return text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\[([^\]]*)\]/g, (match, name) =>
    name === undefined || name === '' ? match : reference(name),
  )
}

export function lintDisplay(display: string, columns: SchemaColumn[]): string | null {
  if (display.trim() === '') return null
  const code = display.replace(STRING_LITERAL, '""')
  let depth = 0
  for (const char of code) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (depth < 0) break
  }
  if (depth !== 0) return tr('Dấu ngoặc đơn chưa cân bằng.', 'Parentheses are not balanced.')
  if (/["']/.test(code.replace(/""/g, ''))) return tr('Dấu nháy chưa được đóng.', 'A quote is not closed.')
  if (/[[\]]/.test(code.replace(/\[[^\]]*\]/g, ''))) return tr('Tên cột chưa đóng ngoặc vuông ]. Hãy chọn cột từ danh sách.', 'A column name is not closed. Pick one from the list.')
  if (/[&|~]/.test(code)) return tr('Hãy dùng and, or, not thay cho & | ~.', 'Use and, or, not instead of & | ~.')
  if (/\*\*|\/\//.test(code)) return tr('Chỉ hỗ trợ các phép tính + - * / %.', 'Only + - * / % are supported as arithmetic operators.')
  if (columns.length > 0) {
    const known = new Set(columns.map((column) => column.name))
    for (const match of code.matchAll(/\[([^\]]*)\]/g)) {
      if (!known.has(match[1])) return tr(`Cột "${match[1]}" không có trong dữ liệu đầu vào của node này.`, `Column "${match[1]}" is not in the input of this node.`)
    }
  }
  return null
}

export function opsFor(column: SchemaColumn | undefined): CompareOp[] {
  return column?.group === 'numeric' ? ['>', '>=', '<', '<=', '==', '!='] : ['==', '!=']
}

export function defaultOp(column: SchemaColumn | undefined): CompareOp {
  return column?.group === 'numeric' ? '>=' : '=='
}

function quote(raw: string) {
  return `"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function conditionLiteral(row: Condition, column: SchemaColumn): string | null {
  const kind = valueKind(column.group)
  if (kind === 'number') return NUMBER_PATTERN.test(row.value.trim()) ? row.value.trim() : null
  if (kind === 'boolean') return row.value === 'true' ? 'True' : row.value === 'false' ? 'False' : null
  return row.value === '' ? null : quote(row.value)
}

function splitTopLevel(text: string): { parts: string[]; join: Join | null } | null {
  const parts: string[] = []
  let join: Join | null = null
  let last = 0
  for (const match of text.matchAll(SPLITTER)) {
    if (match[0] === '(' || match[0] === ')') return null
    if (!match[1]) continue
    const word = match[1].toLowerCase() as Join
    if (join && join !== word) return null
    join = word
    const index = match.index ?? 0
    parts.push(text.slice(last, index).trim())
    last = index + match[0].length
  }
  parts.push(text.slice(last).trim())
  return { parts, join }
}

function parseCondition(part: string, byName: Map<string, SchemaColumn>): Condition | null {
  const match = CONDITION.exec(part)
  if (!match) return null
  const name = match[1] ?? unescape(match[2])
  const column = byName.get(name)
  if (!column) return null
  const op = match[3] as CompareOp
  if (!opsFor(column).includes(op)) return null
  const kind = valueKind(column.group)
  const quoted = match[5] ?? match[6]
  if (kind === 'number' && match[4] !== undefined) return { column: name, op, value: match[4] }
  if (kind === 'boolean' && match[7] !== undefined) return { column: name, op, value: match[7].toLowerCase() }
  if (kind === 'text' && quoted !== undefined) return { column: name, op, value: unescape(quoted) }
  return null
}

export function parseFilter(text: string, columns: SchemaColumn[]): FilterModel | null {
  if (text.trim() === '') return { join: 'and', rows: [] }
  const split = splitTopLevel(text)
  if (!split) return null
  const byName = new Map(columns.map((column) => [column.name, column]))
  const rows: Condition[] = []
  for (const part of split.parts) {
    const row = parseCondition(part, byName)
    if (!row) return null
    rows.push(row)
  }
  return { join: split.join ?? 'and', rows }
}

export function serializeFilter(model: FilterModel, columns: SchemaColumn[]): string {
  const byName = new Map(columns.map((column) => [column.name, column]))
  const pieces: string[] = []
  for (const row of model.rows) {
    const column = byName.get(row.column)
    if (!column || !opsFor(column).includes(row.op)) continue
    const literal = conditionLiteral(row, column)
    if (literal === null) continue
    pieces.push(`${reference(column.name)} ${row.op} ${literal}`)
  }
  return pieces.join(` ${model.join} `)
}

export function describeFilter(model: FilterModel, columns: SchemaColumn[]): string {
  const byName = new Map(columns.map((column) => [column.name, column]))
  const pieces: string[] = []
  for (const row of model.rows) {
    const column = byName.get(row.column)
    if (!column || !opsFor(column).includes(row.op)) continue
    const literal = conditionLiteral(row, column)
    if (literal === null) continue
    const kind = valueKind(column.group)
    const shown = kind === 'text' ? `“${row.value}”` : kind === 'boolean' ? row.value : literal
    pieces.push(`${column.name} ${COMPARE_LABELS[row.op]} ${shown}`)
  }
  return pieces.length === 0
    ? ''
    : tr(
        `Giữ các dòng thỏa ${pieces.join(model.join === 'and' ? ' và ' : ' hoặc ')}.`,
        `Keeps rows where ${pieces.join(model.join === 'and' ? ' and ' : ' or ')}.`,
      )
}

export function emptyArithmetic(): ArithmeticModel {
  return { left: { kind: 'column', value: '' }, op: '*', right: { kind: 'column', value: '' } }
}

function operandFrom(name: string | undefined, quoted: string | undefined, number: string | undefined, numeric: Map<string, SchemaColumn>): Operand | null {
  if (number !== undefined) return { kind: 'number', value: number }
  const column = name ?? (quoted === undefined ? undefined : unescape(quoted))
  if (column === undefined || !numeric.has(column)) return null
  return { kind: 'column', value: column }
}

export function parseArithmetic(text: string, columns: SchemaColumn[]): ArithmeticModel | null {
  if (text.trim() === '') return emptyArithmetic()
  const match = ARITHMETIC.exec(text)
  if (!match) return null
  const numeric = new Map(columns.filter((column) => column.group === 'numeric').map((column) => [column.name, column]))
  const left = operandFrom(match[1], match[2], match[3], numeric)
  const right = operandFrom(match[5], match[6], match[7], numeric)
  if (!left || !right) return null
  return { left, op: match[4] as ArithOp, right }
}

function operandText(operand: Operand, columns: SchemaColumn[]): string | null {
  if (operand.kind === 'number') return NUMBER_PATTERN.test(operand.value.trim()) ? operand.value.trim() : null
  const column = columns.find((item) => item.name === operand.value && item.group === 'numeric')
  return column ? reference(column.name) : null
}

export function serializeArithmetic(model: ArithmeticModel, columns: SchemaColumn[]): string {
  const left = operandText(model.left, columns)
  const right = operandText(model.right, columns)
  return left === null || right === null ? '' : `${left} ${model.op} ${right}`
}

export function describeArithmetic(model: ArithmeticModel, columns: SchemaColumn[]): string {
  if (serializeArithmetic(model, columns) === '') return ''
  const label = (operand: Operand) => operand.value.trim()
  return tr(
    `Tạo cột mới bằng ${label(model.left)} ${ARITH_LABELS[model.op]} ${label(model.right)}.`,
    `Adds a column equal to ${label(model.left)} ${ARITH_LABELS[model.op]} ${label(model.right)}.`,
  )
}
