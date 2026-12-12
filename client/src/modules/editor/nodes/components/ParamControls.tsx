import { useEffect, useRef, useState } from 'react'
import { Checkbox } from '@/shared/components/ui/Checkbox'
import { IconButton } from '@/shared/components/ui/IconButton'
import { Input } from '@/shared/components/ui/Input'
import { Select } from '@/shared/components/ui/Select'
import { ChevronIcon, CloseIcon, TableIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { useResources } from '@/modules/resources/hooks'
import { NodeSchema, ParamMeta, SchemaColumn } from '../../types'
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
import { defaultMapValue, dtypeGroupLabel, enumLabel, orderedEnum, paramInfo } from '../lib/nodeMeta'

export interface ParamContext {
  workspaceId: string
  nodeId: string
  onFormulaNote?: (note: string | null) => void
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

function moveItem<T>(items: T[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

function isInsideDisabledFieldset(element: HTMLElement) {
  return Boolean((element.closest('fieldset') as HTMLFieldSetElement | null)?.disabled)
}

function GripIcon() {
  return (
    <svg className="ol-grip" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="4" r="1.3" />
      <circle cx="11" cy="4" r="1.3" />
      <circle cx="5" cy="8" r="1.3" />
      <circle cx="11" cy="8" r="1.3" />
      <circle cx="5" cy="12" r="1.3" />
      <circle cx="11" cy="12" r="1.3" />
    </svg>
  )
}

interface OrderedRowsProps {
  items: string[]
  onChange: (items: string[]) => void
  numbered: boolean
  movable: boolean
  columns?: Map<string, SchemaColumn>
  isGone?: (name: string) => boolean
}

function OrderedRows({ items, onChange, numbered, movable, columns, isGone }: OrderedRowsProps) {
  const { t } = useLocale()
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)

  if (items.length === 0) return null

  function endDrag() {
    setDragFrom(null)
    setDragOver(null)
  }

  return (
    <ol className="ol">
      {items.map((name, index) => {
        const column = columns?.get(name)
        const gone = isGone?.(name) ?? false
        return (
          <li
            key={name}
            className={cn('ol-row', gone && 'gone', dragFrom === index && 'dragging', dragOver === index && dragFrom !== index && 'over')}
            draggable={movable}
            onDragStart={(event) => {
              if (isInsideDisabledFieldset(event.currentTarget)) {
                event.preventDefault()
                return
              }
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', name)
              setDragFrom(index)
            }}
            onDragOver={(event) => {
              if (dragFrom === null) return
              event.preventDefault()
              setDragOver(index)
            }}
            onDrop={(event) => {
              event.preventDefault()
              if (dragFrom !== null) onChange(moveItem(items, dragFrom, index))
              endDrag()
            }}
            onDragEnd={endDrag}
          >
            {movable && <GripIcon />}
            {numbered && <span className="ol-num">{index + 1}</span>}
            <span className="ol-name" title={name}>
              {name}
            </span>
            {column && <DtypeBadge column={column} />}
            {gone && <span className="cols-type">{t('thiếu', 'missing')}</span>}
            <span className="ol-tools">
              {movable && (
                <>
                  <IconButton size="sm" flat className="ol-up" tip={t('Lên trên', 'Move up')} disabled={index === 0} onClick={() => onChange(moveItem(items, index, index - 1))}>
                    <ChevronIcon />
                  </IconButton>
                  <IconButton size="sm" flat tip={t('Xuống dưới', 'Move down')} disabled={index === items.length - 1} onClick={() => onChange(moveItem(items, index, index + 1))}>
                    <ChevronIcon />
                  </IconButton>
                </>
              )}
              <IconButton size="sm" flat tip={t(`Gỡ ${name}`, `Remove ${name}`)} onClick={() => onChange(items.filter((item) => item !== name))}>
                <CloseIcon />
              </IconButton>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function TextAdder({ existing, onAdd, placeholder }: { existing: string[]; onAdd: (items: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState('')

  function commit(text: string) {
    const parts = text
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
    const fresh = parts.filter((item, index) => parts.indexOf(item) === index && !existing.includes(item))
    if (fresh.length > 0) onAdd(fresh)
    setDraft('')
  }

  return (
    <Input
      value={draft}
      placeholder={placeholder}
      onChange={(event) => {
        const next = event.target.value
        if (next.includes(',')) commit(next)
        else setDraft(next)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        event.preventDefault()
        commit(draft)
      }}
      onBlur={() => {
        if (draft.trim() !== '') commit(draft)
      }}
    />
  )
}

interface ListInputProps {
  value: unknown
  onChange: (value: unknown) => void
  numbered: boolean
  movable: boolean
}

function ListInput({ value, onChange, numbered, movable }: ListInputProps) {
  const { t } = useLocale()
  const items = asStringList(value)

  return (
    <div className="ol-wrap">
      <OrderedRows items={items} onChange={onChange} numbered={numbered} movable={movable} />
      <TextAdder
        existing={items}
        onAdd={(fresh) => onChange([...items, ...fresh])}
        placeholder={items.length > 0 ? t('Thêm cột khác, nhấn Enter', 'Add another column, press Enter') : t('Gõ tên cột rồi nhấn Enter', 'Type a column name, press Enter')}
      />
    </div>
  )
}

function ColumnSelect({ meta, value, onChange, ctx, placeholder, exclude }: SubProps<'column'>) {
  const { t } = useLocale()
  const current = typeof value === 'string' ? value : ''

  if (!hasSchema(ctx.schema) && !ctx.loading) {
    return <Input value={current} placeholder={t('Tên cột', 'Column name')} onChange={(e) => onChange(e.target.value)} />
  }

  const options = inputColumns(ctx.schema, meta.scope, ctx.inPorts)
    .filter((column) => matchesDtype(column, meta.dtype) && !exclude?.has(column.name))
    .map((column) => ({ value: column.name, label: column.name, hint: <DtypeBadge column={column} /> }))

  return (
    <Select
      value={current}
      options={options}
      onChange={onChange}
      placeholder={placeholder ?? t('Chọn một cột', 'Select a column')}
      emptyText={emptyColumnsText(ctx.schema, meta.dtype, ctx.inPorts)}
      loading={ctx.loading}
    />
  )
}

function ColumnChips({ meta, value, onChange, ctx }: SubProps<'columns'>) {
  const { t } = useLocale()
  const selected = asStringList(value)

  if (!hasSchema(ctx.schema) && !ctx.loading) {
    return <ListInput value={value} onChange={onChange} numbered={false} movable={false} />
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
              <button type="button" aria-label={t(`Gỡ ${name}`, `Remove ${name}`)} onClick={() => onChange(selected.filter((item) => item !== name))}>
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
        placeholder={selected.length > 0 ? t('Thêm cột khác', 'Add another column') : t('Chọn một cột', 'Select a column')}
        emptyText={selected.length > 0 ? t('Không còn cột nào', 'No more columns') : emptyColumnsText(ctx.schema, meta.dtype, ctx.inPorts)}
        loading={ctx.loading}
      />
    </div>
  )
}

function OrderedColumns({ meta, value, onChange, ctx }: SubProps<'columns'>) {
  const { t } = useLocale()
  const selected = asStringList(value)

  if (!hasSchema(ctx.schema) && !ctx.loading) {
    return <ListInput value={value} onChange={onChange} numbered movable />
  }

  const columns = inputColumns(ctx.schema, meta.scope, ctx.inPorts)
  const byName = new Map(columns.map((column) => [column.name, column]))
  const available = columns.filter((column) => matchesDtype(column, meta.dtype) && !selected.includes(column.name))
  const options = available.map((column) => ({ value: column.name, label: column.name, hint: <DtypeBadge column={column} /> }))

  return (
    <div className="ol-wrap">
      <OrderedRows items={selected} onChange={onChange} numbered movable columns={byName} isGone={(name) => !ctx.loading && !byName.has(name)} />
      <Select
        value=""
        options={options}
        onChange={(name) => onChange([...selected, name])}
        placeholder={selected.length > 0 ? t('Thêm cột khác', 'Add another column') : t('Chọn một cột', 'Select a column')}
        emptyText={selected.length > 0 ? t('Không còn cột nào', 'No more columns') : emptyColumnsText(ctx.schema, meta.dtype, ctx.inPorts)}
        loading={ctx.loading}
      />
      {(available.length > 0 || selected.length > 0) && (
        <div className="cols-bar">
          <span>{t(`Đã chọn ${selected.length}`, `${selected.length} selected`)}</span>
          {available.length > 0 && (
            <button type="button" className="cols-link" onClick={() => onChange([...selected, ...available.map((column) => column.name)])}>
              {t('Thêm tất cả', 'Add all')}
            </button>
          )}
          {selected.length > 0 && (
            <button type="button" className="cols-link" onClick={() => onChange([])}>
              {t('Bỏ hết', 'Clear')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function ColumnPicker({ meta, value, onChange, ctx, field }: SubProps<'columns'>) {
  const { t } = useLocale()
  const [query, setQuery] = useState('')
  const selected = asStringList(value)

  const display = paramInfo(ctx.nodeType, field)?.display

  if (display === 'ordered') {
    return <OrderedColumns meta={meta} value={value} onChange={onChange} ctx={ctx} field={field} />
  }

  if (display === 'chips') {
    return <ColumnChips meta={meta} value={value} onChange={onChange} ctx={ctx} field={field} />
  }

  if (!hasSchema(ctx.schema) && !ctx.loading) {
    return <ListInput value={value} onChange={onChange} numbered={false} movable={false} />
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
        <Input value={query} placeholder={t('Lọc theo tên cột', 'Filter columns')} onChange={(e) => setQuery(e.target.value)} />
      )}
      <div className="cols-bar">
        <span>{t(`Đã chọn ${selected.length}`, `${selected.length} selected`)}</span>
        <button type="button" className="cols-link" onClick={selectAll}>
          {t('Chọn tất cả', 'Select all')}
        </button>
        <button type="button" className="cols-link" onClick={() => onChange([])}>
          {t('Bỏ chọn hết', 'Clear')}
        </button>
      </div>
      <div className="cols-list thin-scrollbar">
        {ctx.loading && columns.length === 0 && <div className="cols-empty">{t('Đang tải…', 'Loading…')}</div>}
        {!ctx.loading && columns.length === 0 && gone.length === 0 && (
          <div className="cols-empty">{emptyColumnsText(ctx.schema, undefined, ctx.inPorts)}</div>
        )}
        {gone.map((name) => (
          <div key={`gone:${name}`} className="cols-item gone">
            <Checkbox label={name} checked onChange={() => toggle(name)} />
            <span className="cols-type">{t('thiếu', 'missing')}</span>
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
                {!allowed && meta.dtype && <span className="cols-type">{t(`chỉ ${dtypeGroupLabel(meta.dtype)}`, `${dtypeGroupLabel(meta.dtype)} only`)}</span>}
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
  const { t } = useLocale()
  return (
    <Select
      value={typeof value === 'string' ? value : ''}
      options={orderedEnum(ctx.nodeType, field, meta.options).map((option) => ({
        value: option,
        label: enumLabel(ctx.nodeType, field, option),
      }))}
      onChange={onChange}
      placeholder={placeholder ?? t('Chọn…', 'Select…')}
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
  const { t } = useLocale()
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (typeof value === 'number' ? String(value) : '')
  const error = numberError(text, typeName, minimum)

  return (
    <>
      <Input
        inputMode="decimal"
        value={text}
        placeholder={t('Nhập số', 'Number')}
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
  const { t } = useLocale()
  const name = firstColumn(ctx.params[meta.like])
  const column = inputColumns(ctx.schema, undefined, ctx.inPorts).find((item) => item.name === name)
  const kind = valueKind(column?.group)

  if (kind === 'boolean') {
    return (
      <Select
        value={value === true ? 'true' : value === false ? 'false' : ''}
        options={[
          { value: 'true', label: t('Đúng (True)', 'True') },
          { value: 'false', label: t('Sai (False)', 'False') },
        ]}
        onChange={(next) => onChange(next === 'true')}
        placeholder={t('Chọn…', 'Select…')}
      />
    )
  }

  if (kind === 'number') {
    return <NumberField typeName="float" value={value} onChange={onChange} />
  }

  return <TextField value={value} onChange={onChange} placeholder={placeholder ?? t('Giá trị', 'Value')} />
}

function ResourceSelect({ value, onChange, ctx }: SubProps<'resource'>) {
  const { t } = useLocale()
  const { data, isLoading } = useResources(ctx.workspaceId)

  return (
    <Select
      value={typeof value === 'string' ? value : ''}
      options={(data?.keys ?? []).map((key) => ({ value: key, label: key, icon: <TableIcon /> }))}
      onChange={onChange}
      placeholder={t('Chọn một dataset', 'Select a dataset')}
      emptyText={t('Chưa có dataset nào - hãy nhập từ mục Tài nguyên', 'No datasets yet - import one from the Resources tab')}
      loading={isLoading}
    />
  )
}

function MapEditor({ meta, value, onChange, ctx, field }: SubProps<'map'>) {
  const { t } = useLocale()
  const [rows, setRows] = useState<MapRow[]>(() => rowsFrom(value))
  const emitted = useRef(snapshot(value))
  const listRef = useRef<HTMLDivElement>(null)
  const previousCount = useRef(rows.length)
  const info = paramInfo(ctx.nodeType, field)
  const reserved = info?.exclude ? new Set(asStringList(ctx.params[info.exclude])) : new Set<string>()
  const movable = info?.display === 'ordered'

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
        {rows.map((row, index) => (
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
            <span className="kv-tools">
              {movable && (
                <>
                  <IconButton size="sm" flat className="ol-up" tip={t('Lên trên', 'Move up')} disabled={index === 0} onClick={() => commit(moveItem(rows, index, index - 1))}>
                    <ChevronIcon />
                  </IconButton>
                  <IconButton size="sm" flat tip={t('Xuống dưới', 'Move down')} disabled={index === rows.length - 1} onClick={() => commit(moveItem(rows, index, index + 1))}>
                    <ChevronIcon />
                  </IconButton>
                </>
              )}
              <IconButton size="sm" flat tip={t('Xóa', 'Remove')} onClick={() => commit(rows.filter((item) => item.id !== row.id))}>
                <CloseIcon />
              </IconButton>
            </span>
          </div>
        ))}
      </div>
      <button type="button" className="cols-link kv-add" onClick={() => setRows([...rows, blankRow()])}>
        + {info?.add ?? t('Thêm dòng', 'Add row')}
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
