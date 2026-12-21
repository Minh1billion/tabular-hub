import { Fragment, useEffect, useRef, useState } from 'react'
import { Input } from '@/shared/components/ui/Input'
import { Toggle } from '@/shared/components/ui/Toggle'
import { AlertIcon, CheckIcon, ChevronIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { tr } from '@/shared/lib/i18n'
import { cn } from '@/shared/lib/cn'
import { NodeDescriptor } from '@/modules/editor/types'
import { GraphNode, NodeSchema } from '../../types'
import { MetaControl, ParamContext } from './ParamControls'
import { ExpressionField } from './ExpressionField'
import { BinEditor } from './BinEditor'
import { SchemaDiff } from './SchemaDiff'
import { NodeExample } from './NodeExample'
import { isRecord } from '../lib/params'
import { fieldSection, nodeHint, orderFields, paramInfo, paramLabel, paramLevel, placeholderFor, portLabel } from '../lib/nodeMeta'

interface NodeInspectorProps {
  workspaceId: string
  node: GraphNode
  descriptor?: NodeDescriptor
  category?: string
  nodeSchema?: NodeSchema
  schemaLoading?: boolean
  schemaStale?: boolean
  readOnly?: boolean
  lockedNotice?: string
  nodeErrors?: string[]
  onChange: (params: Record<string, unknown>) => void
}

interface FieldSpec {
  name: string
  typeName: string
  required: boolean
}

function listItemType(typeName: string) {
  return typeName.startsWith('list[') ? typeName.slice(5, -1) : null
}

function fieldValueToText(value: unknown, typeName: string): string {
  if (value === undefined || value === null) return ''
  if (typeName.startsWith('list[')) return Array.isArray(value) ? value.join(', ') : ''
  if (typeName === 'dict' || typeName === 'object') {
    if (typeof value === 'string') return value
    return JSON.stringify(value)
  }
  return String(value)
}

function splitItems(text: string) {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function textToFieldValue(text: string, typeName: string): unknown {
  if (typeName === 'bool') return text === 'true'
  if (typeName === 'int') return text.trim() === '' ? undefined : Number.parseInt(text, 10)
  if (typeName === 'float') return text.trim() === '' ? undefined : Number.parseFloat(text)
  const item = listItemType(typeName)
  if (item) {
    const items = splitItems(text)
    if (item === 'float') return items.map((entry) => Number.parseFloat(entry))
    if (item === 'int') return items.map((entry) => Number.parseInt(entry, 10))
    return items
  }
  if (typeName === 'dict' || typeName === 'object') {
    if (text.trim() === '') return undefined
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }
  return text.trim() === '' ? undefined : text
}

function validateText(text: string, typeName: string): string | null {
  if (typeName === 'int') {
    if (text.trim() === '') return null
    return /^-?\d+$/.test(text.trim()) ? null : tr('Vui lòng nhập số nguyên', 'Enter a whole number')
  }
  if (typeName === 'float') {
    if (text.trim() === '') return null
    return /^-?\d+(\.\d+)?$/.test(text.trim()) ? null : tr('Vui lòng nhập một số', 'Enter a number')
  }
  const item = listItemType(typeName)
  if (item === 'float') {
    return splitItems(text).every((entry) => /^-?\d+(\.\d+)?$/.test(entry)) ? null : tr('Nhập các số phân cách bằng dấu phẩy', 'Enter numbers separated by commas')
  }
  if (item === 'int') {
    return splitItems(text).every((entry) => /^-?\d+$/.test(entry)) ? null : tr('Nhập các số nguyên phân cách bằng dấu phẩy', 'Enter whole numbers separated by commas')
  }
  if (typeName === 'dict' || typeName === 'object') {
    if (text.trim() === '') return null
    try {
      JSON.parse(text)
      return null
    } catch {
      return tr('Nhập giá trị hợp lệ', 'Enter a valid value')
    }
  }
  return null
}

function trimParams(params: Record<string, unknown>, descriptor?: NodeDescriptor): Record<string, unknown> | null {
  let changed = false
  const next: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(params)) {
    if (descriptor?.param_meta?.[name]?.kind === 'value') {
      next[name] = value
    } else if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed !== value) changed = true
      next[name] = trimmed
    } else if (Array.isArray(value)) {
      const items = value.map((item) => (typeof item === 'string' ? item.trim() : item))
      if (items.some((item, index) => item !== value[index])) changed = true
      next[name] = items
    } else if (isRecord(value)) {
      const entries = Object.entries(value)
      if (entries.some(([key]) => key.trim() !== key)) {
        changed = true
        next[name] = Object.fromEntries(entries.map(([key, entry]) => [key.trim(), entry]))
      } else {
        next[name] = value
      }
    } else {
      next[name] = value
    }
  }
  return changed ? next : null
}

function isSet(value: unknown) {
  if (value === undefined || value === null || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  return true
}

function FieldShell({
  name,
  label,
  required,
  help,
  children,
}: {
  name: string
  label: string
  required: boolean
  help?: string
  children: React.ReactNode
}) {
  const { t } = useLocale()
  return (
    <div className="field" data-tour={`field-${name}`}>
      <label className="field-label">
        {label}
        {!required && <em>{t('tùy chọn', 'optional')}</em>}
      </label>
      {children}
      {help && <p className="hint insp-help m-0">{help}</p>}
    </div>
  )
}

export function NodeInspector({
  workspaceId,
  node,
  descriptor,
  category = 'Transform',
  nodeSchema,
  schemaLoading = false,
  schemaStale = false,
  readOnly = false,
  lockedNotice,
  nodeErrors,
  onChange,
}: NodeInspectorProps) {
  const { t } = useLocale()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [formulaNote, setFormulaNote] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const latest = useRef({ params: node.params, descriptor, readOnly, onChange })
  latest.current = { params: node.params, descriptor, readOnly, onChange }

  useEffect(
    () => () => {
      const { params, descriptor: current, readOnly: locked, onChange: commit } = latest.current
      if (locked) return
      const trimmed = trimParams(params, current)
      if (trimmed) commit(trimmed)
    },
    [],
  )

  const fields: FieldSpec[] = descriptor
    ? orderFields(node.type, [
        ...Object.entries(descriptor.required).map(([name, typeName]) => ({ name, typeName, required: true })),
        ...Object.entries(descriptor.optional).map(([name, typeName]) => ({ name, typeName, required: false })),
      ]).filter((field) => paramLevel(node.type, field.name) !== 'hidden')
    : []
  const normalFields = fields.filter((field) => paramLevel(node.type, field.name) === 'normal')
  const advancedFields = fields.filter((field) => paramLevel(node.type, field.name) === 'advanced')
  const onlyAdvanced = normalFields.length === 0 && advancedFields.length > 0
  const mainFields = onlyAdvanced ? advancedFields : normalFields
  const moreFields = onlyAdvanced ? [] : advancedFields
  const moreInUse = moreFields.filter((field) => isSet(node.params[field.name])).length
  const [moreOpen, setMoreOpen] = useState(moreInUse > 0)
  const [footOpen, setFootOpen] = useState(false)
  const ports = descriptor?.in_ports && descriptor.in_ports.length > 1 ? descriptor.in_ports : null
  const missing = fields.filter((field) => field.required && !isSet(node.params[field.name])).map((field) => paramLabel(node.type, field.name))

  const hint = nodeHint(node.type)
  const shownPorts = lockedNotice ? null : ports

  const errorList = nodeErrors ?? []
  const missingShort = missing.length > 2 ? `${missing.slice(0, 2).join(', ')}…` : missing.join(', ')
  const status = formulaNote
    ? { warn: true, short: t('Lỗi công thức', 'Formula error'), full: t('Công thức đang có lỗi', 'The formula has an error'), extra: 0 }
    : missing.length > 0
      ? {
          warn: true,
          short: t(`Thiếu: ${missingShort}`, `Missing: ${missingShort}`),
          full: missing.length > 2 ? t(`Còn thiếu: ${missing.join(', ')}`, `Missing: ${missing.join(', ')}`) : t(`Thiếu: ${missingShort}`, `Missing: ${missingShort}`),
          extra: 0,
        }
      : errorList.length > 0
        ? { warn: true, short: errorList[0], full: errorList.join('; '), extra: errorList.length - 1 }
        : { warn: false, short: t('Đã thiết lập đủ', 'All set'), full: '', extra: 0 }
  const expandable = status.warn && (status.full !== status.short || status.extra > 0 || status.short.length > 34)

  function setParam(fieldName: string, value: unknown) {
    onChange({ ...node.params, [fieldName]: value })
  }

  function setParams(patch: Record<string, unknown>) {
    onChange({ ...node.params, ...patch })
  }

  function handleFieldInput(fieldName: string, typeName: string, text: string) {
    setDrafts((current) => ({ ...current, [fieldName]: text }))
    const error = validateText(text, typeName)
    setErrors((current) => ({ ...current, [fieldName]: error ?? '' }))
    if (!error) setParam(fieldName, textToFieldValue(text, typeName))
  }

  const paramContext: ParamContext = {
    workspaceId,
    nodeId: node.id,
    onFormulaNote: setFormulaNote,
    nodeType: node.type,
    params: node.params,
    schema: nodeSchema,
    inPorts: descriptor?.in_ports ?? null,
    loading: schemaLoading,
  }

  function renderField({ name, typeName, required }: FieldSpec) {
    const info = paramInfo(node.type, name)
    const title = paramLabel(node.type, name)
    const meta = descriptor?.param_meta?.[name]

    if (node.type === 'bin' && name === 'breaks') {
      return (
        <FieldShell key={name} name={name} label={title} required={required} help={info?.help}>
          <BinEditor breaks={node.params.breaks} labels={node.params.labels} onChange={setParams} />
        </FieldShell>
      )
    }

    if (meta) {
      return (
        <FieldShell key={name} name={name} label={title} required={required} help={info?.help}>
          <MetaControl
            meta={meta}
            typeName={typeName}
            field={name}
            value={node.params[name]}
            onChange={(value) => setParam(name, value)}
            ctx={paramContext}
            placeholder={required ? undefined : t('Mặc định', 'Default')}
          />
        </FieldShell>
      )
    }

    if (name === 'expression' && (typeName === 'str' || typeName === 'string')) {
      return (
        <FieldShell key={name} name={name} label={title} required={required} help={info?.help}>
          <ExpressionField
            value={node.params[name]}
            onChange={(value) => setParam(name, value)}
            ctx={paramContext}
            nodeType={node.type}
          />
        </FieldShell>
      )
    }

    if (typeName === 'bool') {
      const checked = Boolean(node.params[name])
      return (
        <div key={name} className="field field-switch" data-tour={`field-${name}`}>
          <Toggle on={checked} onChange={(value) => setParam(name, value)} label={title} />
          {info?.help && <p className="hint insp-help m-0">{info.help}</p>}
        </div>
      )
    }

    const text = drafts[name] ?? fieldValueToText(node.params[name], typeName)

    return (
      <FieldShell key={name} name={name} label={title} required={required} help={info?.help}>
        <Input
          value={text}
          onChange={(e) => handleFieldInput(name, typeName, e.target.value)}
          placeholder={placeholderFor(node.type, name, typeName) || (required ? undefined : t('Mặc định', 'Default'))}
        />
        {errors[name] && <span className="err">{errors[name]}</span>}
      </FieldShell>
    )
  }

  return (
    <div className="insp" data-cat={category}>
      {(hint || shownPorts) && (
        <div className="insp-top">
          {hint && <p className="insp-desc">{hint}</p>}
          {shownPorts && (
            <ul className="insp-ports">
              {shownPorts.map((port) => {
                const columns = nodeSchema?.inputs[port]
                return (
                  <li key={port} className={cn(!columns && 'off')}>
                    <span>{portLabel(port)}</span>
                    <em>{columns ? t(`${columns.length} cột`, `${columns.length} columns`) : t('chưa có cột', 'no columns yet')}</em>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      <div className="insp-scroll thin-scrollbar">
        {lockedNotice ? (
          <p className="insp-note err" role="alert">
            {lockedNotice}
          </p>
        ) : (
          <>
            {!descriptor ? (
              <p className="dock-empty">{t('Loại node này hiện không khả dụng.', 'This node type is not available.')}</p>
            ) : mainFields.length === 0 && moreFields.length === 0 ? (
              <p className="dock-empty">{t('Node này không cần thiết lập tham số nào.', 'Nothing to set up for this node.')}</p>
            ) : (
              <fieldset disabled={readOnly} className="insp-grid border-0 m-0 min-w-0">
                {mainFields.map((field) => {
                  const section = fieldSection(node.type, field.name)
                  return (
                    <Fragment key={field.name}>
                      {section && (
                        <div className="insp-sub">
                          <b>{section.title}</b>
                          <span>{section.note}</span>
                        </div>
                      )}
                      {renderField(field)}
                    </Fragment>
                  )
                })}
                {moreFields.length > 0 && (
                  <div className="insp-more">
                    <button type="button" className="insp-more-toggle" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
                      <ChevronIcon className={cn('chev', moreOpen && 'open')} />
                      <span>{t('Tùy chọn thêm', 'More options')}</span>
                      {moreInUse > 0 && <em>{t(`đã đặt ${moreInUse}`, `${moreInUse} set`)}</em>}
                    </button>
                    {(moreOpen || readOnly) && <div className="insp-more-body">{moreFields.map(renderField)}</div>}
                  </div>
                )}
              </fieldset>
            )}
            {descriptor && (
              <SchemaDiff
                schema={nodeSchema}
                inPorts={descriptor.in_ports}
                failed={Boolean(nodeErrors?.length)}
                blocked={missing.length > 0 || Boolean(formulaNote)}
                loading={schemaLoading}
                stale={schemaStale}
              />
            )}
          </>
        )}
        {descriptor && <NodeExample key={node.id} type={node.type} />}
      </div>

      {descriptor && fields.length > 0 && !lockedNotice && (
        <div className={cn('insp-foot', status.warn && 'warn')} role="status">
          {status.warn ? <AlertIcon /> : <CheckIcon />}
          {expandable ? (
            <button type="button" className="insp-foot-btn tip-host" data-tip={footOpen ? undefined : status.full} data-side="top" aria-expanded={footOpen} onClick={() => setFootOpen((value) => !value)}>
              <span className={cn('insp-foot-text', footOpen && 'open')}>{footOpen ? status.full : status.short}</span>
              {!footOpen && status.extra > 0 && <b className="insp-foot-more">+{status.extra}</b>}
              <ChevronIcon className={cn('insp-foot-chev', footOpen && 'open')} />
            </button>
          ) : (
            <span className="insp-foot-text">{status.short}</span>
          )}
        </div>
      )}
    </div>
  )
}
