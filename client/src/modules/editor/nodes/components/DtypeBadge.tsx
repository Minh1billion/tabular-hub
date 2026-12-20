import { SchemaColumn } from '../../types'

export function isFloatDtype(dtype: string): boolean {
  return /float|double|decimal|^f\d+$/i.test(dtype)
}

export function dtypeGlyph(column: SchemaColumn): string {
  const dtype = column.dtype.toLowerCase()
  if (column.group === 'numeric') return isFloatDtype(dtype) ? '1.5' : '123'
  if (column.group === 'boolean') return 'T/F'
  if (/date|time|duration/.test(dtype)) return 'Date'
  if (column.group === 'text' || /str|utf|categor|enum/.test(dtype)) return 'Abc'
  return column.dtype
}

export function DtypeBadge({ column }: { column: SchemaColumn }) {
  const kind = column.group === 'numeric' ? (isFloatDtype(column.dtype) ? 'float' : 'int') : undefined
  return (
    <span className="dtype" data-group={column.group} data-kind={kind} title={column.dtype} aria-label={column.dtype}>
      {dtypeGlyph(column)}
    </span>
  )
}
