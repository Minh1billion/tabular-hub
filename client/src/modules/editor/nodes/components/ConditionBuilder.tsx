import { useEffect, useMemo, useState } from 'react'
import { SchemaColumn } from '../../types'
import { Select } from '@/shared/components/ui/Select'
import { Input } from '@/shared/components/ui/Input'
import { Segmented } from '@/shared/components/ui/Segmented'
import { IconButton } from '@/shared/components/ui/IconButton'
import { CloseIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { valueKind } from '../lib/params'
import {
  COMPARE_LABELS,
  Condition,
  Join,
  NUMBER_PATTERN,
  defaultOp,
  describeFilter,
  opsFor,
  parseFilter,
  serializeFilter,
} from '../lib/expression'
import { DtypeBadge } from './DtypeBadge'

const EMPTY: Condition = { column: '', op: '>=', value: '' }

interface ConditionBuilderProps {
  value: string
  onChange: (value: string) => void
  columns: SchemaColumn[]
}

export function ConditionBuilder({ value, onChange, columns }: ConditionBuilderProps) {
  const { t } = useLocale()
  const joinOptions: { value: Join; label: string }[] = [
    { value: 'and', label: t('Tất cả', 'All') },
    { value: 'or', label: t('Bất kỳ', 'Any') },
  ]
  const booleanOptions: { value: 'true' | 'false'; label: string }[] = [
    { value: 'true', label: 'True' },
    { value: 'false', label: 'False' },
  ]
  const initial = useMemo(() => parseFilter(value, columns), [])
  const [join, setJoin] = useState<Join>(initial?.join ?? 'and')
  const [rows, setRows] = useState<Condition[]>(initial && initial.rows.length > 0 ? initial.rows : [EMPTY])
  const byName = useMemo(() => new Map(columns.map((column) => [column.name, column])), [columns])
  const options = useMemo(
    () => columns.map((column) => ({ value: column.name, label: column.name, hint: <DtypeBadge column={column} /> })),
    [columns],
  )

  useEffect(() => {
    if (serializeFilter({ join, rows }, columns) === value) return
    const parsed = parseFilter(value, columns)
    if (!parsed) return
    setJoin(parsed.join)
    setRows(parsed.rows.length > 0 ? parsed.rows : [EMPTY])
  }, [value])

  function commit(nextJoin: Join, nextRows: Condition[]) {
    setJoin(nextJoin)
    setRows(nextRows)
    onChange(serializeFilter({ join: nextJoin, rows: nextRows }, columns))
  }

  function patch(index: number, change: Partial<Condition>) {
    commit(join, rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  }

  function pickColumn(index: number, name: string) {
    const row = rows[index]
    const column = byName.get(name)
    const previous = byName.get(row.column)
    const sameKind = Boolean(previous && column && valueKind(previous.group) === valueKind(column.group))
    const keepOp = sameKind && column !== undefined && opsFor(column).includes(row.op)
    const nextValue = sameKind ? row.value : column && valueKind(column.group) === 'boolean' ? 'true' : ''
    patch(index, { column: name, op: keepOp ? row.op : defaultOp(column), value: nextValue })
  }

  function remove(index: number) {
    commit(join, rows.length === 1 ? [EMPTY] : rows.filter((_, i) => i !== index))
  }

  const invalidNumber = rows.some((row) => {
    const column = byName.get(row.column)
    return column !== undefined && valueKind(column.group) === 'number' && row.value.trim() !== '' && !NUMBER_PATTERN.test(row.value.trim())
  })
  const summary = describeFilter({ join, rows }, columns)

  return (
    <div className="cb">
      {rows.length > 1 && (
        <div className="cb-join">
          <span>{t('Giữ các dòng thỏa', 'Keep rows that match')}</span>
          <Segmented value={join} options={joinOptions} onChange={(next) => commit(next, rows)} />
        </div>
      )}

      <div className="cb-rows thin-scrollbar">
        {rows.map((row, index) => {
          const column = byName.get(row.column)
          const kind = column ? valueKind(column.group) : 'text'
          return (
            <div key={index} className="cb-row">
              <Select value={row.column} options={options} onChange={(name) => pickColumn(index, name)} placeholder={t('Chọn một cột', 'Choose a column')} />
              <div className="cb-line">
                <div className="cb-op">
                  <Select
                    value={row.op}
                    options={opsFor(column).map((op) => ({ value: op, label: COMPARE_LABELS[op] }))}
                    onChange={(op) => patch(index, { op: op as Condition['op'] })}
                  />
                </div>
                <div className="cb-val">
                  {kind === 'boolean' ? (
                    <Segmented
                      value={(row.value === 'false' ? 'false' : 'true') as 'true' | 'false'}
                      options={booleanOptions}
                      onChange={(next) => patch(index, { value: next })}
                    />
                  ) : (
                    <Input
                      value={row.value}
                      disabled={!column}
                      inputMode={kind === 'number' ? 'decimal' : undefined}
                      placeholder={kind === 'number' ? t('Số', 'Number') : t('Văn bản', 'Text')}
                      aria-invalid={kind === 'number' && row.value.trim() !== '' && !NUMBER_PATTERN.test(row.value.trim())}
                      onChange={(event) => patch(index, { value: event.target.value })}
                    />
                  )}
                </div>
                <IconButton size="sm" flat tip={t('Xóa điều kiện', 'Remove condition')} onClick={() => remove(index)}>
                  <CloseIcon />
                </IconButton>
              </div>
            </div>
          )
        })}
      </div>

      <button type="button" className="cols-link kv-add" onClick={() => commit(join, [...rows, EMPTY])}>
        + {t('Thêm điều kiện', 'Add condition')}
      </button>

      {invalidNumber ? <p className="expr-note warn">{t('Vui lòng nhập số hợp lệ, ví dụ 4.5.', 'Enter a valid number, for example 4.5.')}</p> : summary && <p className="expr-note">{summary}</p>}
    </div>
  )
}
