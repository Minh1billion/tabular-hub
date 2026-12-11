import { KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import { SchemaColumn } from '../../types'
import { Segmented } from '@/shared/components/ui/Segmented'
import { useLocale } from '@/shared/hooks/useLocale'
import { inputColumns } from '../lib/params'
import { fromDisplay, lintDisplay, parseArithmetic, parseFilter, toDisplay } from '../lib/expression'
import { ArithmeticBuilder } from './ArithmeticBuilder'
import { ConditionBuilder } from './ConditionBuilder'
import { ExpressionCode } from './ExpressionCode'
import { ExpressionExplain } from './ExpressionExplain'
import { InsertPopover } from './InsertPopover'
import { ParamContext } from './ParamControls'

const OPERATORS = ['+', '-', '*', '/', '>=', '<=', '>', '<', '==', '!=', 'and', 'or']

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
  const { t } = useLocale()
  const display = toDisplay(text)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(display.length)

  const before = display.slice(0, caret)
  const token = /\[([^\]]*)$/.exec(before)
  const prefix = token ? token[1].toLowerCase() : null
  const shown = prefix === null ? columns : columns.filter((column) => column.name.toLowerCase().startsWith(prefix))
  const warning = lintDisplay(display, columns)
  const boxRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const [manual, setManual] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const typing = focused && !dismissed && token !== null
  const open = columns.length > 0 && (manual || typing)
  const hint = warning ?? (typing && shown.length > 0 ? t('Nhấn Tab để điền nhanh', 'Tab to complete') : null)

  useEffect(() => {
    if (prefix === null) setDismissed(false)
  }, [prefix])

  const close = useCallback(() => {
    setManual(false)
    setDismissed(true)
  }, [])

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
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      return
    }
    if (event.key === 'Tab' && token && shown.length > 0 && !event.shiftKey) {
      event.preventDefault()
      insertColumn(shown[0])
    }
  }

  return (
    <>
      <div ref={boxRef} className={`expr-box${warning ? ' warn' : ''}`}>
        <div className="expr-layer" aria-hidden="true">
          <ExpressionCode text={display} columns={columns.map((column) => column.name)} />
          {'\u200b'}
        </div>
        <textarea
          ref={inputRef}
          className="expr-layer expr-input"
          aria-label={t('Biểu thức', 'Expression')}
          spellCheck={false}
          value={display}
          placeholder={example(nodeType, columns)}
          onChange={(event) => {
            setCaret(event.target.selectionStart)
            onChange(fromDisplay(event.target.value.replace(/\n/g, ' ')))
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
        />
      </div>

      <div className="expr-bar">
        {columns.length > 0 && (
          <button
            ref={toggleRef}
            type="button"
            className="expr-insert"
            aria-expanded={open}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => (open ? close() : setManual(true))}
          >
            + {t('Chèn', 'Insert')}
          </button>
        )}
        {hint && <p className={`expr-note${warning ? ' warn' : ''}`}>{hint}</p>}
      </div>

      {!warning && <ExpressionExplain display={display} nodeType={nodeType} />}

      {open && (
        <InsertPopover
          anchorRef={boxRef}
          toggleRef={toggleRef}
          columns={columns}
          operators={OPERATORS}
          prefix={typing ? prefix : null}
          layoutKey={display}
          onColumn={insertColumn}
          onOperator={(operator) => insertText(operator, true)}
          onClose={close}
        />
      )}
    </>
  )
}

export function ExpressionField({ value, onChange, ctx, nodeType }: ExpressionFieldProps) {
  const { t } = useLocale()
  const modeOptions: { value: Mode; label: string }[] = [
    { value: 'builder', label: t('Trực quan', 'Builder') },
    { value: 'advanced', label: t('Nâng cao', 'Advanced') },
  ]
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
            <Segmented value={showBuilder ? 'builder' : 'advanced'} options={modeOptions} onChange={pick} />
          ) : (
            <span className="expr-tag">{t('Nâng cao', 'Advanced')}</span>
          )}
        </div>
      )}

      {showBuilder && nodeType === 'filter' && <ConditionBuilder value={text} onChange={onChange} columns={columns} />}
      {showBuilder && nodeType === 'derive' && <ArithmeticBuilder value={text} onChange={onChange} columns={columns} />}
      {!showBuilder && <AdvancedEditor text={text} onChange={onChange} columns={columns} nodeType={nodeType} />}
    </div>
  )
}
