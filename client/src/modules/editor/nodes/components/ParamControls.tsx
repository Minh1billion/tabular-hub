import { useEffect, useRef, useState } from 'react'
import { Checkbox } from '@/shared/components/ui/Checkbox'
import { IconButton } from '@/shared/components/ui/IconButton'
import { Input } from '@/shared/components/ui/Input'
import { Select } from '@/shared/components/ui/Select'
import { CloseIcon, TableIcon } from '@/shared/components/ui/icons'
import { cn } from '@/shared/lib/cn'
import { useResources } from '@/modules/resources/hooks'
import { NodeSchema, ParamMeta } from '../../types'
import { DtypeBadge } from './DtypeBadge'
import {
  asStringList,
  emptyColumnsText,
  firstColumn,
  hasSchema,
  inputColumns,
  isRecord,
  matchesDtype,
  numberError,
  parseNumber,
  valueKind,
} from '../lib/params'
import { defaultMapValue, enumLabel, orderedEnum, paramInfo } from '../lib/nodeMeta'

export interface ParamContext {
  workspaceId: string
  nodeType: string
  params: Record<string, unknown>
  schema?: NodeSchema
  inPorts: string[] | null
  loading: boolean
}

export interface ControlProps {
  meta: ParamMeta
  typeName: string
  field: string
  value: unknown
  onChange: (value: unknown) => void
  ctx: ParamContext
  placeholder?: string
  exclude?: Set<string>
}

type Meta<K extends ParamMeta['kind']> = Extract<ParamMeta, { kind: K }>

type SubProps<K extends ParamMeta['kind']> = Omit<ControlProps, 'meta' | 'typeName'> & { meta: Meta<K> }

interface MapRow {
  id: number
  key: string
  value: unknown
}

let rowSequence = 0

function blankRow(): MapRow {
  rowSequence += 1
  return { id: rowSequence, key: '', value: undefined }
}

function rowsFrom(value: unknown): MapRow[] {
  const entries = isRecord(value) ? Object.entries(value) : []
  if (entries.length === 0) return [blankRow()]
  return entries.map(([key, entryValue]) => {
    rowSequence += 1
    return { id: rowSequence, key, value: entryValue }
  })
}

function snapshot(value: unknown) {
  return JSON.stringify(value ?? null)
}

function ListTextInput({ value, onChange }: { value: unknown; onChange: (value: unknown) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? asStringList(value).join(', ')

  return (
    <Input
      value={text}
      placeholder="Column names, separated by commas"
      onChange={(e) => {
        setDraft(e.target.value)
        onChange(
          e.target.value
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
        )
      }}
    />
  )
}

function ColumnSelect({ meta, value, onChange, ctx, placeholder, exclude }: SubProps<'column'>) {
  const current = typeof value === 'string' ? value : ''

  if (!hasSchema(ctx.schema) && !ctx.loading) {
    return <Input value={current} placeholder="Column name" onChange={(e) => onChange(e.target.value)} />
  }

  const options = inputColumns(ctx.schema, meta.scope, ctx.inPorts)
    .filter((column) => matchesDtype(column, meta.dtype) && !exclude?.has(column.name))
    .map((column) => ({ value: column.name, label: column.name, hint: <DtypeBadge column={column} /> }))

  return (
    <Select
      value={current}
      options={options}
      onChange={onChange}
      placeholder={placeholder ?? 'Select a column'}
      emptyText={emptyColumnsText(ctx.schema, meta.dtype)}
      loading={ctx.loading}
    />
  )
}

function ColumnChips({ meta, value, onChange, ctx }: SubProps<'columns'>) {
  const selected = asStringList(value)

  if (!hasSchema(ctx.schema) && !ctx.loading) {
    return <ListTextInput value={value} onChange={onChange} />
  }

  const columns = inputColumns(ctx.schema, meta.scope, ctx.inPorts)
  const known = new Set(columns.map((column) => column.name))
  const options = columns
    .filter((column) => matchesDtype(column, meta.dtype) && !selected.includes(column.name))
    .map((column) => ({ value: column.name, label: column.name, hint: <DtypeBadge column={column} /> }))

  return (
    <div className="chips">
      {selected.length > 0 && (
        <div className="chips-row thin-scrollbar">
          {selected.map((name) => (
            <span key={name} className={cn('chip', !known.has(name) && !ctx.loading && 'gone')}>
              <span className="chip-text">{name}</span>
              <button type="button" aria-label={`Remove ${name}`} onClick={() => onChange(selected.filter((item) => item !== name))}>
                <CloseIcon />
              </button>
            </span>
          ))}
        </div>
      )}
      <Select
        value=""
        options={options}
        onChange={(name) => onChange([...selected, name])}
        placeholder={selected.length > 0 ? 'Add another column' : 'Select a column'}
        emptyText={selected.length > 0 ? 'No more columns' : emptyColumnsText(ctx.schema, meta.dtype)}
        loading={ctx.loading}
      />
    </div>
  )
}

function ColumnPicker({ meta, value, onChange, ctx, field }: SubProps<'columns'>) {
  const [query, setQuery] = useState('')
  const selected = asStringList(value)

  if (paramInfo(ctx.nodeType, field)?.display === 'chips') {
    return <ColumnChips meta={meta} value={value} onChange={onChange} ctx={ctx} field={field} />
  }

  if (!hasSchema(ctx.schema) && !ctx.loading) {
    return <ListTextInput value={value} onChange={onChange} />
  }

  const columns = inputColumns(ctx.schema, meta.scope, ctx.inPorts)
  const known = new Set(columns.map((column) => column.name))
  const gone = selected.filter((name) => !known.has(name))
  const needle = query.trim().toLowerCase()
  const shown = columns.filter((column) => column.name.toLowerCase().includes(needle))

  function toggle(name: string) {
    onChange(selected.includes(name) ? selected.filter((item) => item !== name) : [...selected, name])
  }

  function selectAll() {
    onChange(columns.filter((column) => matchesDtype(column, meta.dtype)).map((column) => column.name))
  }

  return (
    <div className="cols">
      {columns.length > 8 && (
        <Input value={query} placeholder="Filter columns" onChange={(e) => setQuery(e.target.value)} />
      )}
      <div className="cols-bar">
        <span>{selected.length} selected</span>
        <button type="button" className="cols-link" onClick={selectAll}>
          All
        </button>
        <button type="button" className="cols-link" onClick={() => onChange([])}>
          None
        </button>
      </div>
      <div className="cols-list thin-scrollbar">
        {ctx.loading && columns.length === 0 && <div className="cols-empty">Loading…</div>}
        {!ctx.loading && columns.length === 0 && gone.length === 0 && (
          <div className="cols-empty">{emptyColumnsText(ctx.schema, undefined)}</div>
        )}
        {gone.map((name) => (
          <div key={`gone:${name}`} className="cols-item gone">
            <Checkbox label={name} checked onChange={() => toggle(name)} />
            <span className="cols-type">missing</span>
          </div>
        ))}
        {shown.map((column) => {
          const allowed = matchesDtype(column, meta.dtype)
          return (
            <div key={column.name} className={cn('cols-item', !allowed && 'off')}>
              <Checkbox
                label={column.name}
                checked={selected.includes(column.name)}
                disabled={!allowed}
                onChange={() => toggle(column.name)}
              />
              <span className="cols-meta">
                {!allowed && <span className="cols-type">{meta.dtype} only</span>}
                <DtypeBadge column={column} />
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function EnumSelect({ meta, value, onChange, ctx, field, placeholder }: SubProps<'enum'>) {
  return (
    <Select
      value={typeof value === 'string' ? value : ''}
      options={orderedEnum(ctx.nodeType, field, meta.options).map((option) => ({
        value: option,
        label: enumLabel(ctx.nodeType, field, option),
      }))}
      onChange={onChange}
      placeholder={placeholder ?? 'Select…'}
    />
  )
}

function NumberField({
  typeName,
  minimum,
  value,
  onChange,
}: {
  typeName: string
  minimum?: number
  value: unknown
  onChange: (value: unknown) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (typeof value === 'number' ? String(value) : '')
  const error = numberError(text, typeName, minimum)

  return (
    <>
      <Input
        inputMode="decimal"
        value={text}
        placeholder="Number"
        onChange={(e) => {
          const next = e.target.value
          setDraft(next)
          if (!numberError(next, typeName, minimum)) onChange(parseNumber(next, typeName))
        }}
      />
      {error && <span className="err">{error}</span>}
    </>
  )
}

function TextField({ value, onChange, placeholder }: { value: unknown; onChange: (value: unknown) => void; placeholder?: string }) {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value)
  return <Input value={text} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
}

function TypedValue({ meta, value, onChange, ctx, placeholder }: SubProps<'value'>) {
  const name = firstColumn(ctx.params[meta.like])
  const column = inputColumns(ctx.schema, undefined, ctx.inPorts).find((item) => item.name === name)
  const kind = valueKind(column?.group)

  if (kind === 'boolean') {
    return (
      <Select
        value={value === true ? 'true' : value === false ? 'false' : ''}
        options={[
          { value: 'true', label: 'True' },
          { value: 'false', label: 'False' },
        ]}
        onChange={(next) => onChange(next === 'true')}
        placeholder="Select…"
      />
    )
  }

  if (kind === 'number') {
    return <NumberField typeName="float" value={value} onChange={onChange} />
  }

  return <TextField value={value} onChange={onChange} placeholder={placeholder ?? 'Value'} />
}

function ResourceSelect({ value, onChange, ctx }: SubProps<'resource'>) {
  const { data, isLoading } = useResources(ctx.workspaceId)

  return (
    <Select
      value={typeof value === 'string' ? value : ''}
      options={(data?.keys ?? []).map((key) => ({ value: key, label: key, icon: <TableIcon /> }))}
      onChange={onChange}
      placeholder="Select a dataset"
      emptyText="No datasets yet — import one from the Resources tab"
      loading={isLoading}
    />
  )
}

function MapEditor({ meta, value, onChange, ctx, field }: SubProps<'map'>) {
  const [rows, setRows] = useState<MapRow[]>(() => rowsFrom(value))
  const emitted = useRef(snapshot(value))
  const listRef = useRef<HTMLDivElement>(null)
  const previousCount = useRef(rows.length)
  const info = paramInfo(ctx.nodeType, field)
  const reserved = info?.exclude ? new Set(asStringList(ctx.params[info.exclude])) : new Set<string>()

  useEffect(() => {
    const incoming = snapshot(value)
    if (incoming === emitted.current) return
    emitted.current = incoming
    setRows(rowsFrom(value))
  }, [value])

  useEffect(() => {
    if (rows.length > previousCount.current) listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
    previousCount.current = rows.length
  }, [rows.length])

  function commit(next: MapRow[]) {
    const kept = next.length > 0 ? next : [blankRow()]
    setRows(kept)
    const filled = kept.filter((row) => row.key !== '')
    const result = filled.length > 0 ? Object.fromEntries(filled.map((row) => [row.key, row.value])) : undefined
    emitted.current = snapshot(result)
    onChange(result)
  }

  function setKey(row: MapRow, key: string) {
    const group = inputColumns(ctx.schema, undefined, ctx.inPorts).find((column) => column.name === key)?.group
    const entry = row.value === undefined ? defaultMapValue(ctx.nodeType, field, group) : row.value
    commit(rows.map((item) => (item.id === row.id ? { ...item, key, value: entry } : item)))
  }

  function setEntry(row: MapRow, entry: unknown) {
    commit(rows.map((item) => (item.id === row.id ? { ...item, value: entry } : item)))
  }

  return (
    <div className="kv">
      <div ref={listRef} className="kv-list thin-scrollbar">
        {rows.map((row) => (
          <div className="kv-row" key={row.id}>
            <MetaControl
              meta={meta.key}
              typeName="str"
              field={field}
              value={row.key}
              onChange={(next) => setKey(row, next == null ? '' : String(next))}
              ctx={ctx}
              exclude={new Set([...reserved, ...rows.filter((item) => item.id !== row.id).map((item) => item.key)])}
            />
            <MetaControl meta={meta.value} typeName="str" field={field} value={row.value} onChange={(next) => setEntry(row, next)} ctx={ctx} />
            <IconButton size="sm" flat tip="Remove" onClick={() => commit(rows.filter((item) => item.id !== row.id))}>
              <CloseIcon />
            </IconButton>
          </div>
        ))}
      </div>
      <button type="button" className="cols-link kv-add" onClick={() => setRows([...rows, blankRow()])}>
        + {info?.add ?? 'Add row'}
      </button>
    </div>
  )
}

export function MetaControl({ meta, typeName, field, value, onChange, ctx, placeholder, exclude }: ControlProps) {
  switch (meta.kind) {
    case 'column':
      return <ColumnSelect meta={meta} field={field} value={value} onChange={onChange} ctx={ctx} placeholder={placeholder} exclude={exclude} />
    case 'columns':
      return <ColumnPicker meta={meta} field={field} value={value} onChange={onChange} ctx={ctx} />
    case 'enum':
      return <EnumSelect meta={meta} field={field} value={value} onChange={onChange} ctx={ctx} placeholder={placeholder} />
    case 'number':
      return <NumberField typeName={typeName} minimum={meta.min} value={value} onChange={onChange} />
    case 'text':
      return <TextField value={value} onChange={onChange} placeholder={placeholder} />
    case 'value':
      return <TypedValue meta={meta} field={field} value={value} onChange={onChange} ctx={ctx} placeholder={placeholder} />
    case 'resource':
      return <ResourceSelect meta={meta} field={field} value={value} onChange={onChange} ctx={ctx} />
    case 'map':
      return <MapEditor meta={meta} field={field} value={value} onChange={onChange} ctx={ctx} />
  }
}
