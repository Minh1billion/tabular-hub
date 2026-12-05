import { SchemaColumn } from '../../types'

function glyph(column: SchemaColumn): string {
  const dtype = column.dtype.toLowerCase()
  if (column.group === 'numeric') return '123'
  if (column.group === 'boolean') return 'T/F'
  if (/date|time|duration/.test(dtype)) return 'Date'
  if (column.group === 'text' || /str|utf|categor|enum/.test(dtype)) return 'Abc'
  return column.dtype
}

export function DtypeBadge({ column }: { column: SchemaColumn }) {
  return (
    <span className="dtype" data-group={column.group} title={column.dtype} aria-label={column.dtype}>
      {glyph(column)}
    </span>
  )
}
