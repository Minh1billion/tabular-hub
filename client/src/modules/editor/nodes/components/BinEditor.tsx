import { useEffect, useRef, useState } from 'react'
import { Input } from '@/shared/components/ui/Input'
import { IconButton } from '@/shared/components/ui/IconButton'
import { CloseIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { NUMBER_PATTERN } from '../lib/expression'

interface BinRow {
  id: number
  bound: string
  label: string
}

interface BinState {
  rows: BinRow[]
  tail: string
}

type BinResult = {
  breaks: number[] | undefined
  labels: string[] | undefined
}

interface BinEditorProps {
  breaks: unknown
  labels: unknown
  onChange: (patch: BinResult) => void
}

let rowSequence = 0

function blankRow(bound = '', label = ''): BinRow {
  rowSequence += 1
  return { id: rowSequence, bound, label }
}

function readNumbers(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item)) : []
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item : '')) : []
}

function stateFrom(breaks: unknown, labels: unknown): BinState {
  const numbers = readNumbers(breaks)
  const names = readStrings(labels)
  if (numbers.length === 0) return { rows: [blankRow()], tail: '' }
  return {
    rows: numbers.map((value, index) => blankRow(String(value), names[index] ?? '')),
    tail: names[numbers.length] ?? '',
  }
}

function isNumber(text: string) {
  return NUMBER_PATTERN.test(text.trim())
}

function rangeTexts(breaks: number[]): string[] {
  return [...breaks.map((value, index) => (index === 0 ? `≤ ${value}` : `${breaks[index - 1]} – ${value}`)), `> ${breaks[breaks.length - 1]}`]
}

function toResult(state: BinState): BinResult {
  const seen = new Set<number>()
  const valid = state.rows.filter((row) => {
    if (!isNumber(row.bound)) return false
    const value = Number(row.bound.trim())
    if (seen.has(value)) return false
    seen.add(value)
    return true
  })
  if (valid.length === 0) return { breaks: undefined, labels: undefined }
  const breaks = valid.map((row) => Number(row.bound.trim()))
  const named = valid.some((row) => row.label.trim() !== '') || state.tail.trim() !== ''
  if (!named) return { breaks, labels: undefined }
  const ranges = rangeTexts(breaks)
  return {
    breaks,
    labels: [...valid.map((row, index) => row.label.trim() || ranges[index]), state.tail.trim() || ranges[breaks.length]],
  }
}

function snapshot(breaks: unknown, labels: unknown) {
  return JSON.stringify([breaks ?? null, labels ?? null])
}

function sortRows(rows: BinRow[]): BinRow[] {
  const numeric = rows.filter((row) => isNumber(row.bound)).sort((a, b) => Number(a.bound.trim()) - Number(b.bound.trim()))
  return [...numeric, ...rows.filter((row) => !isNumber(row.bound))]
}

export function BinEditor({ breaks, labels, onChange }: BinEditorProps) {
  const { t } = useLocale()
  const [state, setState] = useState<BinState>(() => stateFrom(breaks, labels))
  const emitted = useRef(snapshot(breaks, labels))

  useEffect(() => {
    const incoming = snapshot(breaks, labels)
    if (incoming === emitted.current) return
    emitted.current = incoming
    setState(stateFrom(breaks, labels))
  }, [breaks, labels])

  function commit(next: BinState) {
    setState(next)
    const result = toResult(next)
    emitted.current = snapshot(result.breaks, result.labels)
    onChange(result)
  }

  function patchRow(id: number, change: Partial<BinRow>) {
    commit({ ...state, rows: state.rows.map((row) => (row.id === id ? { ...row, ...change } : row)) })
  }

  function removeRow(id: number) {
    const rows = state.rows.filter((row) => row.id !== id)
    commit({ ...state, rows: rows.length > 0 ? rows : [blankRow()] })
  }

  const bounds = state.rows.map((row) => row.bound.trim()).filter((text) => text !== '')
  const duplicate = new Set(bounds.map(Number)).size !== bounds.length
  const invalid = state.rows.some((row) => row.bound.trim() !== '' && !isNumber(row.bound))
  const lastValid = [...state.rows].reverse().find((row) => isNumber(row.bound))

  return (
    <div className="bin">
      {state.rows.map((row, index) => {
        const previous = index > 0 ? state.rows[index - 1].bound.trim() : ''
        const bad = row.bound.trim() !== '' && !isNumber(row.bound)
        return (
          <div className="bin-row" key={row.id}>
            <div className="bin-line">
              <span className="bin-op">{index === 0 ? '≤' : `${previous || '…'} –`}</span>
              <Input
                value={row.bound}
                inputMode="decimal"
                placeholder={t('Mốc', 'Boundary')}
                aria-invalid={bad}
                onChange={(event) => patchRow(row.id, { bound: event.target.value })}
                onBlur={() => commit({ ...state, rows: sortRows(state.rows) })}
              />
              <IconButton size="sm" flat tip={t('Xóa khoảng', 'Remove range')} onClick={() => removeRow(row.id)}>
                <CloseIcon />
              </IconButton>
            </div>
            <Input value={row.label} placeholder={t('Tên khoảng (không bắt buộc)', 'Range name (optional)')} onChange={(event) => patchRow(row.id, { label: event.target.value })} />
          </div>
        )
      })}

      {lastValid && (
        <div className="bin-row">
          <div className="bin-line">
            <span className="bin-op">{`> ${lastValid.bound.trim()}`}</span>
          </div>
          <Input value={state.tail} placeholder={t('Tên khoảng (không bắt buộc)', 'Range name (optional)')} onChange={(event) => commit({ ...state, tail: event.target.value })} />
        </div>
      )}

      <button type="button" className="cols-link kv-add" onClick={() => setState({ ...state, rows: [...state.rows, blankRow()] })}>
        + {t('Thêm mốc', 'Add boundary')}
      </button>

      {invalid && <p className="expr-note warn">{t('Mốc phải là số hợp lệ, ví dụ 10 hoặc 2.5.', 'Boundaries must be valid numbers, for example 10 or 2.5.')}</p>}
      {!invalid && duplicate && <p className="expr-note warn">{t('Các mốc phải khác nhau.', 'Boundaries must be different.')}</p>}
    </div>
  )
}
