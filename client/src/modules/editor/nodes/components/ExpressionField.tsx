import { KeyboardEvent, useEffect, useRef, useState } from 'react'
import { SchemaColumn } from '../../types'
import { Segmented } from '@/shared/components/ui/Segmented'
import { inputColumns } from '../lib/params'
import { fromDisplay, lintDisplay, parseArithmetic, parseFilter, toDisplay } from '../lib/expression'
import { ArithmeticBuilder } from './ArithmeticBuilder'
import { ConditionBuilder } from './ConditionBuilder'
import { DtypeBadge } from './DtypeBadge'
import { ParamContext } from './ParamControls'

const OPERATORS = ['+', '-', '*', '/', '>=', '<=', '>', '<', '==', '!=', 'and', 'or']
const OPERATOR_PATTERN = />=|<=|==|!=|\band\b|\bor\b|[+\-*/<>]/g
const LITERAL_PATTERN = /\[[^\]]*\]|'[^']*'|"[^"]*"/g
const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'builder', label: 'Builder' },
  { value: 'advanced', label: 'Advanced' },
]

type Mode = 'builder' | 'advanced'

interface ExpressionFieldProps {
  value: unknown
  onChange: (value: unknown) => void
  ctx: ParamContext
  nodeType: string
}

function example(nodeType: string, columns: SchemaColumn[]) {
  const numeric = columns.filter((column) => column.group === 'numeric')
  const [first, second] = numeric
  if (nodeType === 'filter') return first ? `[${first.name}] > 0` : '[rating] >= 4.5'
  if (first && second) return `[${first.name}] * [${second.name}]`
  if (first) return `[${first.name}] * 2`
  return '[price] * [stock]'
}

function canBuild(nodeType: string, text: string, columns: SchemaColumn[]) {
  if (columns.length === 0) return false
  if (nodeType === 'filter') return parseFilter(text, columns) !== null
  if (nodeType === 'derive') return parseArithmetic(text, columns) !== null
  return false
}

interface AdvancedEditorProps {
  text: string
  onChange: (value: string) => void
  columns: SchemaColumn[]
  nodeType: string
}

function AdvancedEditor({ text, onChange, columns, nodeType }: AdvancedEditorProps) {
  const display = toDisplay(text)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(display.length)

  const before = display.slice(0, caret)
  const token = /\[([^\]]*)$/.exec(before)
  const prefix = token ? token[1].toLowerCase() : null
  const shown = prefix === null ? columns : columns.filter((column) => column.name.toLowerCase().startsWith(prefix))
  const warning = lintDisplay(display, columns)
  const hint = warning ?? (token && shown.length > 0 ? 'Tab to complete' : null)
  const usedOperators = new Set<string>(display.replace(LITERAL_PATTERN, ' ').match(OPERATOR_PATTERN) ?? [])

  function place(next: string, position: number) {
    onChange(fromDisplay(next))
    setCaret(position)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(position, position)
    })
  }

  function insertColumn(column: SchemaColumn) {
    const ref = `[${column.name}]`
    if (token) {
      const start = caret - token[0].length
      place(display.slice(0, start) + ref + display.slice(caret), start + ref.length)
      return
    }
    insertText(ref)
  }

  function insertText(snippet: string, spaced = false) {
    const el = inputRef.current
    const start = el?.selectionStart ?? display.length
    const end = el?.selectionEnd ?? display.length
    const left = display.slice(0, start)
    const right = display.slice(end)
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

  const lines = Math.min(5, Math.max(2, Math.ceil(display.length / 34)))

  return (
    <>
      <textarea
        ref={inputRef}
        className="input expr-input"
        rows={lines}
        spellCheck={false}
        value={display}
        placeholder={example(nodeType, columns)}
        onChange={(event) => {
          setCaret(event.target.selectionStart)
          onChange(fromDisplay(event.target.value.replace(/\n/g, ' ')))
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
              className={`expr-chip${token && index === 0 ? ' first' : ''}${display.includes(`[${column.name}]`) ? ' used' : ''}`}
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
            className={`expr-op${usedOperators.has(operator) ? ' used' : ''}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insertText(operator, true)}
          >
            {operator}
          </button>
        ))}
      </div>

      {hint && <p className={`expr-note${warning ? ' warn' : ''}`}>{hint}</p>}
    </>
  )
}

export function ExpressionField({ value, onChange, ctx, nodeType }: ExpressionFieldProps) {
  const text = typeof value === 'string' ? value : ''
  const columns = inputColumns(ctx.schema, undefined, ctx.inPorts)
  const supported = nodeType === 'filter' || nodeType === 'derive'
  const buildable = supported && canBuild(nodeType, text, columns)
  const [mode, setMode] = useState<Mode>(buildable ? 'builder' : 'advanced')
  const chosenRef = useRef(false)
  const hadColumnsRef = useRef(columns.length > 0)

  useEffect(() => {
    if (mode === 'builder' && !buildable) setMode('advanced')
  }, [mode, buildable])

  useEffect(() => {
    if (columns.length === 0) {
      hadColumnsRef.current = false
      return
    }
    if (hadColumnsRef.current) return
    hadColumnsRef.current = true
    if (!chosenRef.current && buildable) setMode('builder')
  }, [columns.length, buildable])

  function pick(next: Mode) {
    if (next === 'builder' && !buildable) return
    chosenRef.current = true
    setMode(next)
  }

  const showBuilder = supported && mode === 'builder' && buildable
  const canSwitch = supported && columns.length > 0

  return (
    <div className="expr">
      {canSwitch && (
        <div className="expr-mode">
          {buildable ? (
            <Segmented value={showBuilder ? 'builder' : 'advanced'} options={MODE_OPTIONS} onChange={pick} />
          ) : (
            <span className="expr-tag">Advanced</span>
          )}
        </div>
      )}

      {showBuilder && nodeType === 'filter' && <ConditionBuilder value={text} onChange={onChange} columns={columns} />}
      {showBuilder && nodeType === 'derive' && <ArithmeticBuilder value={text} onChange={onChange} columns={columns} />}
      {!showBuilder && <AdvancedEditor text={text} onChange={onChange} columns={columns} nodeType={nodeType} />}
    </div>
  )
}
