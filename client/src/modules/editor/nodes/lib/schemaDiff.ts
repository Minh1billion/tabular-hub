import { NodeSchema, SchemaColumn } from '../../types'

export type ColumnChange = 'added' | 'removed' | 'changed' | 'same'

export interface ColumnDiff {
  name: string
  change: ColumnChange
  dtype: string
  group: string
  from?: string
  fromGroup?: string
}

export interface SchemaDiffResult {
  rows: ColumnDiff[]
  added: number
  removed: number
  changed: number
  same: number
}

export type SchemaPanelState = 'none' | 'ready' | 'source' | 'failed' | 'waiting'

export function diffSchema(input: SchemaColumn[], output: SchemaColumn[]): SchemaDiffResult {
  const before = new Map(input.map((column) => [column.name, column]))
  const after = new Set(output.map((column) => column.name))

  const rows: ColumnDiff[] = output.map((column) => {
    const previous = before.get(column.name)
    if (!previous) return { name: column.name, change: 'added', dtype: column.dtype, group: column.group }
    if (previous.dtype !== column.dtype) return { name: column.name, change: 'changed', dtype: column.dtype, group: column.group, from: previous.dtype, fromGroup: previous.group }
    return { name: column.name, change: 'same', dtype: column.dtype, group: column.group }
  })

  let anchor = -1
  for (const column of input) {
    if (after.has(column.name)) {
      anchor = rows.findIndex((row) => row.name === column.name && row.change !== 'removed')
      continue
    }
    anchor += 1
    rows.splice(anchor, 0, { name: column.name, change: 'removed', dtype: column.dtype, group: column.group })
  }

  const count = (change: ColumnChange) => rows.filter((row) => row.change === change).length
  return { rows, added: count('added'), removed: count('removed'), changed: count('changed'), same: count('same') }
}

export function listSchema(output: SchemaColumn[]): SchemaDiffResult {
  const rows: ColumnDiff[] = output.map((column) => ({ name: column.name, change: 'same', dtype: column.dtype, group: column.group }))
  return { rows, added: 0, removed: 0, changed: 0, same: rows.length }
}

export function schemaPanelState(schema: NodeSchema | undefined, inputs: SchemaColumn[], failed: boolean): SchemaPanelState {
  if (!schema) return 'none'
  if (schema.output) return Object.keys(schema.inputs).length === 0 ? 'source' : 'ready'
  if (failed || inputs.length > 0) return 'failed'
  return 'waiting'
}
