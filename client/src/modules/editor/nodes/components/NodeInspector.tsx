import { useState } from 'react'
import { Input } from '@/shared/components/ui/Input'
import { Toggle } from '@/shared/components/ui/Toggle'
import { ChevronIcon } from '@/shared/components/ui/icons'
import { cn } from '@/shared/lib/cn'
import { NodeIcon } from '../icons'
import { NodeDescriptor } from '@/modules/editor/types'
import { GraphNode, NodeSchema, ParamMeta } from '../../types'
import { MetaControl, ParamContext } from './ParamControls'
import { ExpressionField } from './ExpressionField'
import { hasSchema } from '../lib/params'
import { nodeHint, nodeLabel, paramInfo, paramLabel, paramLevel, placeholderFor } from '../lib/nodeMeta'

interface NodeInspectorProps {
  workspaceId: string
  node: GraphNode
  descriptor?: NodeDescriptor
  category?: string
  nodeSchema?: NodeSchema
  schemaLoading?: boolean
  schemaApproximate?: boolean
  readOnly?: boolean
  onChange: (params: Record<string, unknown>) => void
  onRename: (name: string) => void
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
  if (typeName === 'int') return text.trim() === '' ? undefined : parseInt(text, 10)
  if (typeName === 'float') return text.trim() === '' ? undefined : parseFloat(text)
  const item = listItemType(typeName)
  if (item) {
    const items = splitItems(text)
    if (item === 'float') return items.map((entry) => parseFloat(entry))
    if (item === 'int') return items.map((entry) => parseInt(entry, 10))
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
    return /^-?\d+$/.test(text.trim()) ? null : 'Enter a whole number'
  }
  if (typeName === 'float') {
    if (text.trim() === '') return null
    return /^-?\d+(\.\d+)?$/.test(text.trim()) ? null : 'Enter a number'
  }
  const item = listItemType(typeName)
  if (item === 'float') {
    return splitItems(text).every((entry) => /^-?\d+(\.\d+)?$/.test(entry)) ? null : 'Enter numbers separated by commas'
  }
  if (item === 'int') {
    return splitItems(text).every((entry) => /^-?\d+$/.test(entry)) ? null : 'Enter whole numbers separated by commas'
  }
  if (typeName === 'dict' || typeName === 'object') {
    if (text.trim() === '') return null
    try {
      JSON.parse(text)
      return null
    } catch {
      return 'Enter a valid value'
    }
  }
  return null
}

function isSet(value: unknown) {
  if (value === undefined || value === null || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  return true
}

function FieldShell({
  label,
  required,
  help,
  children,
}: {
  label: string
  required: boolean
  help?: string
  children: React.ReactNode
}) {
  return (
    <div className="field">
      <label className="field-label">
        {label}
        {required && <i>*</i>}
      </label>
      {children}
      {help && <p className="hint insp-help m-0">{help}</p>}
    </div>
  )
}

function usesColumns(meta: ParamMeta): boolean {
  if (meta.kind === 'column' || meta.kind === 'columns') return true
  if (meta.kind === 'map') return usesColumns(meta.key) || usesColumns(meta.value)
  return false
}

export function NodeInspector({
  workspaceId,
  node,
  descriptor,
  category = 'Transform',
  nodeSchema,
  schemaLoading = false,
  schemaApproximate = false,
  readOnly = false,
  onChange,
  onRename,
}: NodeInspectorProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [isEditingName, setIsEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(node.name)

  const fields: FieldSpec[] = descriptor
    ? [
        ...Object.entries(descriptor.required).map(([name, typeName]) => ({ name, typeName, required: true })),
        ...Object.entries(descriptor.optional).map(([name, typeName]) => ({ name, typeName, required: false })),
      ].filter((field) => paramLevel(node.type, field.name) !== 'hidden')
    : []
  const mainFields = fields.filter((field) => paramLevel(node.type, field.name) === 'normal')
  const moreFields = fields.filter((field) => paramLevel(node.type, field.name) === 'advanced')
  const moreInUse = moreFields.filter((field) => isSet(node.params[field.name])).length
  const [moreOpen, setMoreOpen] = useState(moreInUse > 0)

  const label = nodeLabel(node.type)
  const needsColumns = Object.values(descriptor?.param_meta ?? {}).some(usesColumns)
  const missingSchema = needsColumns && !schemaLoading && !hasSchema(nodeSchema)
  const hint = nodeHint(node.type)

  function submitRename() {
    const trimmed = nameDraft.trim()
    setIsEditingName(false)
    if (trimmed && trimmed !== node.name) onRename(trimmed)
    else setNameDraft(node.name)
  }

  function setParam(fieldName: string, value: unknown) {
    onChange({ ...node.params, [fieldName]: value })
  }

  function handleFieldInput(fieldName: string, typeName: string, text: string) {
    setDrafts((current) => ({ ...current, [fieldName]: text }))
    const error = validateText(text, typeName)
    setErrors((current) => ({ ...current, [fieldName]: error ?? '' }))
    if (!error) setParam(fieldName, textToFieldValue(text, typeName))
  }

  const paramContext: ParamContext = {
    workspaceId,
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

    if (meta) {
      return (
        <FieldShell key={name} label={title} required={required} help={info?.help}>
          <MetaControl
            meta={meta}
            typeName={typeName}
            field={name}
            value={node.params[name]}
            onChange={(value) => setParam(name, value)}
            ctx={paramContext}
            placeholder={required ? undefined : 'Default'}
          />
        </FieldShell>
      )
    }

    if (name === 'expression' && (typeName === 'str' || typeName === 'string')) {
      return (
        <FieldShell key={name} label={title} required={required} help={info?.help}>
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
        <div key={name} className="field">
          <span className="field-label">{title}</span>
          <Toggle on={checked} onChange={(value) => setParam(name, value)} label={checked ? 'On' : 'Off'} />
          {info?.help && <p className="hint insp-help m-0">{info.help}</p>}
        </div>
      )
    }

    const text = drafts[name] ?? fieldValueToText(node.params[name], typeName)

    return (
      <FieldShell key={name} label={title} required={required} help={info?.help}>
        <Input
          value={text}
          onChange={(e) => handleFieldInput(name, typeName, e.target.value)}
          placeholder={placeholderFor(node.type, name, typeName) || (required ? undefined : 'Default')}
        />
        {errors[name] && <span className="err">{errors[name]}</span>}
      </FieldShell>
    )
  }

  return (
    <div className="insp" data-cat={category}>
      <div className="insp-top">
        <div className="insp-head">
          <span className="cat-tile nt">
            <NodeIcon type={node.type} category={category} />
          </span>
          <div className="insp-id">
            {isEditingName ? (
              <input
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={submitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitRename()
                  if (e.key === 'Escape') {
                    setNameDraft(node.name)
                    setIsEditingName(false)
                  }
                }}
                className="insp-name-input"
              />
            ) : (
              <h2
                className="insp-name m-0"
                title={readOnly ? undefined : 'Double-click to rename'}
                onDoubleClick={() => {
                  if (readOnly) return
                  setNameDraft(node.name)
                  setIsEditingName(true)
                }}
              >
                {node.name}
              </h2>
            )}
            {node.name !== label && <small className="insp-kind">{label}</small>}
          </div>
        </div>
        {hint && <p className="insp-desc">{hint}</p>}
      </div>

      <div className="insp-scroll thin-scrollbar">
        {missingSchema && <p className="insp-note">Column suggestions appear once the previous step is connected and fully set up.</p>}
        {!missingSchema && schemaApproximate && (
          <p className="insp-note">The previous step isn’t fully set up yet, so these columns come from an earlier step. Columns it adds may be missing.</p>
        )}
        {!descriptor ? (
          <p className="dock-empty">This node type is not available.</p>
        ) : mainFields.length === 0 && moreFields.length === 0 ? (
          <p className="dock-empty">Nothing to set up for this node.</p>
        ) : (
          <fieldset disabled={readOnly} className="insp-grid border-0 m-0 min-w-0">
            {mainFields.map(renderField)}
            {moreFields.length > 0 && (
              <div className="insp-more">
                <button type="button" className="insp-more-toggle" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
                  <ChevronIcon className={cn('chev', moreOpen && 'open')} />
                  <span>More options</span>
                  {moreInUse > 0 && <em>{moreInUse} set</em>}
                </button>
                {moreOpen && <div className="insp-more-body">{moreFields.map(renderField)}</div>}
              </div>
            )}
          </fieldset>
        )}
      </div>
    </div>
  )
}
