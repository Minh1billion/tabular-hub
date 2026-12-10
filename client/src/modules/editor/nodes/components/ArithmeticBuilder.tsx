import { useEffect, useMemo, useState } from 'react'
import { SchemaColumn } from '../../types'
import { Select } from '@/shared/components/ui/Select'
import { Input } from '@/shared/components/ui/Input'
import { Segmented } from '@/shared/components/ui/Segmented'
import { useLocale } from '@/shared/hooks/useLocale'
import {
  ARITH_LABELS,
  ArithOp,
  ArithmeticModel,
  NUMBER_PATTERN,
  Operand,
  describeArithmetic,
  emptyArithmetic,
  parseArithmetic,
  serializeArithmetic,
} from '../lib/expression'
import { DtypeBadge } from './DtypeBadge'

const NUMBER_OPTION = '__number__'
const OP_OPTIONS = (Object.keys(ARITH_LABELS) as ArithOp[]).map((value) => ({ value, label: ARITH_LABELS[value] }))

interface OperandFieldProps {
  operand: Operand
  columns: SchemaColumn[]
  placeholder: string
  onChange: (operand: Operand) => void
}

function OperandField({ operand, columns, placeholder, onChange }: OperandFieldProps) {
  const { t } = useLocale()
  const numberLabel = t('Một con số…', 'A number…')
  const options = useMemo(
    () => [
      ...columns.map((column) => ({ value: column.name, label: column.name, hint: <DtypeBadge column={column} /> })),
      { value: NUMBER_OPTION, label: numberLabel },
    ],
    [columns, numberLabel],
  )
  const invalid = operand.kind === 'number' && operand.value.trim() !== '' && !NUMBER_PATTERN.test(operand.value.trim())

  return (
    <div className="cb-operand">
      <Select
        value={operand.kind === 'number' ? NUMBER_OPTION : operand.value}
        options={options}
        placeholder={placeholder}
        emptyText={t('Không có cột số nào', 'No numeric columns')}
        onChange={(next) =>
          onChange(next === NUMBER_OPTION ? { kind: 'number', value: operand.kind === 'number' ? operand.value : '' } : { kind: 'column', value: next })
        }
      />
      {operand.kind === 'number' && (
        <Input
          value={operand.value}
          inputMode="decimal"
          placeholder={t('Nhập số', 'Number')}
          aria-invalid={invalid}
          onChange={(event) => onChange({ kind: 'number', value: event.target.value })}
        />
      )}
    </div>
  )
}

interface ArithmeticBuilderProps {
  value: string
  onChange: (value: string) => void
  columns: SchemaColumn[]
}

export function ArithmeticBuilder({ value, onChange, columns }: ArithmeticBuilderProps) {
  const { t } = useLocale()
  const numeric = useMemo(() => columns.filter((column) => column.group === 'numeric'), [columns])
  const [model, setModel] = useState<ArithmeticModel>(() => parseArithmetic(value, columns) ?? emptyArithmetic())

  useEffect(() => {
    if (serializeArithmetic(model, columns) === value) return
    const parsed = parseArithmetic(value, columns)
    if (parsed) setModel(parsed)
  }, [value])

  function commit(next: ArithmeticModel) {
    setModel(next)
    onChange(serializeArithmetic(next, columns))
  }

  const invalid = [model.left, model.right].some(
    (operand) => operand.kind === 'number' && operand.value.trim() !== '' && !NUMBER_PATTERN.test(operand.value.trim()),
  )
  const summary = describeArithmetic(model, columns)

  return (
    <div className="cb">
      <OperandField operand={model.left} columns={numeric} placeholder={t('Giá trị thứ nhất', 'First value')} onChange={(left) => commit({ ...model, left })} />
      <Segmented value={model.op} options={OP_OPTIONS} onChange={(op) => commit({ ...model, op })} />
      <OperandField operand={model.right} columns={numeric} placeholder={t('Giá trị thứ hai', 'Second value')} onChange={(right) => commit({ ...model, right })} />
      {invalid ? <p className="expr-note warn">{t('Vui lòng nhập số hợp lệ, ví dụ 1.2.', 'Enter a valid number, for example 1.2.')}</p> : summary && <p className="expr-note">{summary}</p>}
    </div>
  )
}
