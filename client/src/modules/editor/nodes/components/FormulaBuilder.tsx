import { useEffect, useRef, useState } from 'react'
import { SchemaColumn } from '../../types'
import { Button } from '@/shared/components/ui/Button'
import { useLocale } from '@/shared/hooks/useLocale'
import { toDisplay } from '../lib/expression'
import { COND_KINDS, EMPTY, Loaded, VALUE_KINDS, Want, firstProblem, load, toStored } from '../lib/formula/model'
import { explainExpression } from '../lib/formula/explain'
import { Node } from '../lib/formula/ast'
import { expectsCondition, getAt, removeAt, setAt } from '../lib/formula/path'
import { printText } from '../lib/formula/text'
import { IconButton } from '@/shared/components/ui/IconButton'
import { FormulaText } from './FormulaText'
import { ICONS } from './formulaIcons'
import { FormulaSlot } from './FormulaSlot'
import { ExpressionExplain } from './ExpressionExplain'

interface FormulaBuilderProps {
  value: string
  onChange: (value: string) => void
  columns: SchemaColumn[]
  nodeType: string
  draftKey: string
  onNote?: (note: string | null) => void
}

interface Snapshot {
  state: Loaded
  saved: string
}

const drafts = new Map<string, { base: string; state: Loaded; past: Snapshot[]; future: Snapshot[]; pending: boolean; text?: string }>()

let preferText = false

export function hasPendingFormula(key: string, value: unknown) {
  const draft = drafts.get(key)
  return Boolean(draft?.pending && draft.base === (typeof value === 'string' ? value : ''))
}

export function FormulaBuilder({ value, onChange, columns, nodeType, draftKey, onNote }: FormulaBuilderProps) {
  const { t } = useLocale()
  const want: Want = nodeType === 'filter' ? 'cond' : 'value'
  const [state, setState] = useState<Loaded>(() => {
    const draft = drafts.get(draftKey)
    return draft?.base === value ? draft.state : load(value, want)
  })
  const emitted = useRef(value)
  const history = useRef<{ past: Snapshot[]; future: Snapshot[] }>(
    drafts.get(draftKey)?.base === value ? drafts.get(draftKey)! : { past: [], future: [] },
  )
  const editedAt = useRef(0)
  const [textMode, setTextMode] = useState(() => preferText || drafts.get(draftKey)?.text !== undefined)
  const [dirty, setDirty] = useState(() => drafts.get(draftKey)?.text !== undefined)
  const [version, setVersion] = useState(0)
  const [path, setPath] = useState<number[] | null>(null)

  useEffect(() => {
    if (value === emitted.current) return
    emitted.current = value
    history.current = { past: [], future: [] }
    drafts.delete(draftKey)
    setState(load(value, want))
  }, [value, want, draftKey])

  function apply(next: Loaded, saved: string) {
    const pending = 'model' in next && next.model.k !== 'empty' && toStored(next.model) === ''
    const changed = saved !== emitted.current
    emitted.current = saved
    setDirty(false)
    drafts.set(draftKey, { base: saved, state: next, pending, ...history.current })
    setState(next)
    if (changed) onChange(saved)
  }

  function commit(next: Loaded) {
    const now = Date.now()
    const past = now - editedAt.current < 600 ? history.current.past : [...history.current.past, { state, saved: emitted.current }]
    editedAt.current = now
    history.current = { past, future: [] }
    const stored = 'model' in next ? toStored(next.model) : ''
    apply(next, stored === '' && 'model' in next && next.model.k !== 'empty' ? emitted.current : stored)
  }

  function travel(from: 'past' | 'future') {
    const to = from === 'past' ? 'future' : 'past'
    const stack = history.current[from]
    const target = stack[stack.length - 1]
    if (!target) return
    editedAt.current = 0
    setPath(null)
    history.current = { ...history.current, [from]: history.current[from].slice(0, -1), [to]: [...history.current[to], { state, saved: emitted.current }] }
    apply(target.state, target.saved)
  }

  const model = 'model' in state ? state.model : EMPTY
  const stored = toStored(model)
  const problem = firstProblem(model, columns)
  const incomplete = model.k !== 'empty' && stored === ''

  const saved = value === '' ? '' : explainExpression(toDisplay(value), nodeType)?.math
  let note: string | null = null
  if (problem?.kind === 'number') note = t('Vui lòng nhập số hợp lệ, ví dụ 1.2.', 'Enter a valid number, for example 1.2.')
  else if (problem?.kind === 'column') note = t(`Cột “${problem.name}” không có trong dữ liệu đầu vào của node này.`, `Column “${problem.name}” is not in the input of this node.`)
  else if (incomplete) note = t('Chưa lưu: còn ô trống (viền đỏ).', 'Not saved: fill in the red boxes.')
  if (incomplete && value !== '') note += t(` Đang lưu: ${saved}`, ` Saved version: ${saved}`)

  if (dirty) note = t('Chưa áp dụng: sửa lỗi rồi nhấn Enter.', 'Not applied: fix errors, then press Enter.')

  function keepText(text: string) {
    drafts.set(draftKey, { base: emitted.current, state, ...history.current, pending: true, text })
    setDirty(true)
  }

  useEffect(() => {
    onNote?.(note)
    return () => onNote?.(null)
  }, [note, onNote])

  const target = path ? getAt(model, path) : undefined
  const parentPath = path?.slice(0, -1) ?? []
  const canLift =
    Boolean(path?.length) && target !== undefined && target.k !== 'empty' && (!expectsCondition(model, parentPath, want === 'cond') || COND_KINDS.includes(target.k))

  function edit(next: Node) {
    editedAt.current = 0
    setPath(null)
    commit({ model: next })
  }

  const tool = (icon: keyof typeof ICONS, tip: string, disabled: boolean, onClick: () => void) => (
    <IconButton size="sm" flat tip={tip} disabled={disabled} onClick={onClick}>
      {ICONS[icon]}
    </IconButton>
  )

  const toolbar = (
    <div className="fx-bar">
      <span className="fx-pick">
        {!textMode && (
          <>
            {tool('trash', t('Xóa phần chọn', 'Delete selection'), !target, () => path && edit(removeAt(model, path)))}
            {tool('wider', t('Chọn rộng hơn', 'Select wider'), !path?.length, () => setPath(parentPath))}
            {tool('unwrap', t('Bỏ lớp ngoài', 'Remove outer layer'), !canLift, () => target && edit(setAt(model, parentPath, target)))}
          </>
        )}
      </span>
      {tool('undo', t('Hoàn tác', 'Undo'), history.current.past.length === 0, () => travel('past'))}
      {tool('redo', t('Làm lại', 'Redo'), history.current.future.length === 0, () => travel('future'))}
      {(incomplete || dirty) &&
        tool('discard', t('Bỏ phần chưa lưu', 'Discard unsaved'), false, () => {
          setVersion((current) => current + 1)
          commit(load(value, want))
        })}
      {tool(textMode ? 'blocks' : 'code', textMode ? t('Dạng khối', 'Blocks') : t('Gõ công thức', 'Type formula'), dirty || 'unsupported' in state, () => {
        preferText = !textMode
        setTextMode(!textMode)
      })}
    </div>
  )

  if ('unsupported' in state) {
    return (
      <div className="fb">
        {toolbar}
        <p className="expr-note warn">{t('Công thức này dùng cú pháp mà trình dựng chưa hiển thị được dưới dạng khối. Nội dung được giữ nguyên cho tới khi bạn làm lại.', 'This formula uses syntax the builder cannot show as blocks. It stays as is until you rebuild it.')}</p>
        <code className="fb-raw">{state.unsupported}</code>
        <ExpressionExplain display={state.unsupported} nodeType={nodeType} />
        <Button variant="outline" size="sm" onClick={() => commit({ model: EMPTY })}>
          {t('Làm lại bằng trình dựng', 'Rebuild with the builder')}
        </Button>
      </div>
    )
  }

  return (
    <div className={note ? 'fb bad' : 'fb'}>
      {toolbar}
      {textMode ? (
        <FormulaText
          key={`${version}:${printText(model)}`}
          initial={drafts.get(draftKey)?.text ?? printText(model)}
          want={want}
          columns={columns}
          onDraft={keepText}
          onApply={edit}
        />
      ) : (
      <div
        className="fx"
        role="presentation"
        onKeyDown={(event) => {
          if (!['Delete', 'Backspace'].includes(event.key) || (event.target as HTMLElement).closest('input')) return
          event.preventDefault()
          event.stopPropagation()
          if (path && target) edit(removeAt(model, path))
        }}
      >
      <FormulaSlot
        path={[]}
        picked={path?.join('.') ?? null}
        onFocusPath={setPath}
        node={model}
        want={want}
        kinds={want === 'cond' ? COND_KINDS : VALUE_KINDS}
        columns={columns}
        onChange={(next) => commit({ model: next })}
      />
      </div>
      )}
      {note && <p className="expr-note warn">{note}</p>}
    </div>
  )
}
