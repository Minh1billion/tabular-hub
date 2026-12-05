import { KeyboardEvent, useRef, useState } from 'react'
import { SchemaColumn } from '../../types'
import { inputColumns } from '../lib/params'
import { DtypeBadge } from './DtypeBadge'
import { ParamContext } from './ParamControls'

const OPERATORS = ['+', '-', '*', '/', '>=', '<=', '>', '<', '==', '!=', 'and', 'or']
const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/

interface ExpressionFieldProps {
  value: unknown
  onChange: (value: unknown) => void
  ctx: ParamContext
  nodeType: string
}

function reference(name: string) {
  return SAFE_NAME.test(name) ? `df.${name}` : `pl.col("${name.replace(/"/g, '\\"')}")`
}

function stripStrings(text: string) {
  return text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
}

function example(nodeType: string, columns: SchemaColumn[]) {
  const numeric = columns.filter((column) => column.group === 'numeric')
  const [first, second] = numeric
  if (nodeType === 'filter') return first ? `${reference(first.name)} > 0` : 'df.rating >= 4.5'
  if (first && second) return `${reference(first.name)} * ${reference(second.name)}`
  if (first) return `${reference(first.name)} * 2`
  return 'df.price * df.stock'
}

function lint(text: string, columns: SchemaColumn[]): string | null {
  if (text.trim() === '') return null
  const code = stripStrings(text)
  let depth = 0
  for (const char of code) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (depth < 0) break
  }
  if (depth !== 0) return 'Parentheses are not balanced.'
  if (/["']/.test(code.replace(/""/g, ''))) return 'A quote is not closed.'
  if (/[\[\]]/.test(code)) return 'Square brackets are not supported. Use df.column or pl.col("column name").'
  if (/[&|~]/.test(code)) return 'Use and, or, not instead of & | ~.'
  if (/\*\*|\/\//.test(code)) return 'Only + - * / % are supported as arithmetic operators.'
  if (columns.length > 0) {
    const known = new Set(columns.map((column) => column.name))
    for (const match of text.matchAll(/\bdf\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
      if (!known.has(match[1])) return `Column "${match[1]}" is not in the input of this node.`
    }
    for (const match of text.matchAll(/pl\.col\(\s*(?:"([^"]*)"|'([^']*)')\s*\)/g)) {
      const name = match[1] ?? match[2]
      if (!known.has(name)) return `Column "${name}" is not in the input of this node.`
    }
  }
  return null
}

export function ExpressionField({ value, onChange, ctx, nodeType }: ExpressionFieldProps) {
  const text = typeof value === 'string' ? value : ''
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(text.length)
  const columns = inputColumns(ctx.schema, undefined, ctx.inPorts)

  const before = text.slice(0, caret)
  const token = /\bdf\.([A-Za-z0-9_]*)$/.exec(before)
  const prefix = token ? token[1].toLowerCase() : null
  const shown = prefix === null ? columns : columns.filter((column) => column.name.toLowerCase().startsWith(prefix))
  const warning = lint(text, columns)

  function place(next: string, position: number) {
    onChange(next)
    setCaret(position)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(position, position)
    })
  }

  function insertColumn(column: SchemaColumn) {
    const ref = reference(column.name)
    if (token) {
      const start = caret - token[0].length
      place(text.slice(0, start) + ref + text.slice(caret), start + ref.length)
      return
    }
    insertText(ref)
  }

  function insertText(snippet: string, spaced = false) {
    const el = inputRef.current
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    const left = text.slice(0, start)
    const right = text.slice(end)
    const padLeft = spaced && left !== '' && !left.endsWith(' ') ? ' ' : ''
    const padRight = spaced && !right.startsWith(' ') ? ' ' : ''
    const piece = `${padLeft}${snippet}${padRight}`
    place(left + piece + right, left.length + piece.length)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      return
    }
    if (event.key === 'Tab' && token && shown.length > 0 && !event.shiftKey) {
      event.preventDefault()
      insertColumn(shown[0])
    }
  }

  const lines = Math.min(5, Math.max(2, Math.ceil(text.length / 34)))

  return (
    <div className="expr">
      <textarea
        ref={inputRef}
        className="input expr-input"
        rows={lines}
        spellCheck={false}
        value={text}
        placeholder={example(nodeType, columns)}
        onChange={(event) => {
          setCaret(event.target.selectionStart)
          onChange(event.target.value.replace(/\n/g, ' '))
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
      />

      {columns.length > 0 && (
        <div className="expr-chips" aria-label="Columns">
          {shown.map((column, index) => (
            <button
              key={column.name}
              type="button"
              className={`expr-chip${token && index === 0 ? ' first' : ''}`}
              title={`${column.name} (${column.dtype})`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertColumn(column)}
            >
              <DtypeBadge column={column} />
              <span>{column.name}</span>
            </button>
          ))}
          {shown.length === 0 && <span className="expr-note">No column starts with “{token?.[1]}”.</span>}
        </div>
      )}

      <div className="expr-ops" aria-label="Operators">
        {OPERATORS.map((operator) => (
          <button
            key={operator}
            type="button"
            className="expr-op"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insertText(operator, true)}
          >
            {operator}
          </button>
        ))}
      </div>

      <p className={`expr-note${warning ? ' warn' : ''}`}>
        {warning ?? (token && shown.length > 0 ? 'Press Tab to complete the first match.' : 'Click a column to insert it. Combine conditions with and / or.')}
      </p>
    </div>
  )
}
