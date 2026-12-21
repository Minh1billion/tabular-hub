import { ReactNode, SyntheticEvent } from 'react'
import { SchemaColumn } from '../../types'
import { Select, SelectOption } from '@/shared/components/ui/Select'
import { useLocale } from '@/shared/hooks/useLocale'
import { COMPARE_LABELS, CompareOp, NUMBER_PATTERN } from '../lib/expression'
import { AggFn, BinOp, Kind, Node, anyNode, children, precedence } from '../lib/formula/ast'
import { COND_KINDS, Want, fits, makeNode } from '../lib/formula/model'
import { toDisplay } from '../lib/expression'
import { explainExpression } from '../lib/formula/explain'
import { toEngine } from '../lib/formula/serialize'
import { ICONS } from './formulaIcons'
import { DtypeBadge } from './DtypeBadge'

const ACT = '\u0000'
const GLYPHS: Record<Kind, string> = { col: '▦', num: '#', str: 'Aa', bool: '✓', null: '∅', bin: '±', when: '⑂', agg: 'Σ', cmp: '=', logic: '&', not: '¬', neg: '−', empty: '' }
const VALUES: Kind[] = ['col', 'num', 'str', 'bool', 'bin', 'when', 'agg']

export interface SlotProps {
  node: Node
  want: Want
  kinds: Kind[]
  columns: SchemaColumn[]
  onChange: (node: Node) => void
  numeric?: boolean
  path: number[]
  picked: string | null
  onFocusPath: (path: number[]) => void
}

function slotValue(node: Node): string {
  switch (node.k) {
    case 'col':
      return node.name
    case 'num':
    case 'str':
      return node.value
    case 'bool':
      return String(node.value)
    case 'bin':
      return node.op
    case 'cmp':
      return node.ops[0]
    default:
      return ''
  }
}

const isBlock = (node: Node) => anyNode(node, (item) => item.k === 'when' || item.k === 'logic')

export function FormulaSlot(props: SlotProps) {
  const focus = (event: SyntheticEvent) => {
    event.stopPropagation()
    props.onFocusPath(props.path)
  }
  return (
    <div
      role="presentation"
      className={props.picked === props.path.join('.') ? 'fx-node on' : 'fx-node'}
      data-tour={`fx-slot-${props.path.length > 0 ? props.path.join('-') : 'root'}`}
      data-kind={props.node.k}
      data-val={slotValue(props.node)}
      onClick={focus}
      onFocus={focus}
    >
      <SlotBody {...props} />
    </div>
  )
}

function SlotBody({ node, want, kinds, columns, onChange, numeric, path, picked, onFocusPath }: SlotProps) {
  const { t } = useLocale()
  const names: Partial<Record<Kind, string>> = {
    col: t('một cột', 'a column'),
    num: t('một số', 'a number'),
    str: t('văn bản', 'text'),
    bool: t('đúng / sai', 'true / false'),
    bin: t('phép tính', 'calculation'),
    when: t('nếu … thì', 'if … then'),
    agg: t('thống kê cả cột', 'column statistic'),
    cmp: t('so sánh', 'comparison'),
    logic: t('thêm điều kiện (và / hoặc)', 'combine (and / or)'),
    not: t('phủ định', 'not'),
    empty: t('xóa', 'delete'),
  }
  const columnGroup = t('Cột', 'Columns')
  const expressionGroup = t('Biểu thức', 'Expressions')
  const actionGroup = t('Thao tác', 'Actions')
  const columnOptions: SelectOption[] = columns
    .filter((column) => !numeric || column.group === 'numeric')
    .map((column) => ({ value: column.name, label: column.name, group: columnGroup, hint: <DtypeBadge column={column} /> }))

  function token(role: string, value: string, options: SelectOption[], onPick: (value: string) => void, placeholder?: string) {
    const choices: Kind[] = node.k === 'empty' ? kinds.filter((kind) => kind !== 'col') : [...kinds.filter((kind) => kind !== node.k), 'empty']
    const actions = choices.map((kind) => ({ value: ACT + kind, label: names[kind] ?? kind, icon: kind === 'empty' ? ICONS.trash : <span className="fx-glyph">{GLYPHS[kind]}</span>, group: kind === 'empty' ? actionGroup : expressionGroup, hint: ' ' }))
    const kept = children(node).filter((item) => item.k !== 'empty' && fits(item, want) && toEngine(item) !== null)
    const unwrap = kept.map((item, index) => ({
      value: `${ACT}keep:${index}`,
      icon: ICONS.unwrap,
      group: actionGroup,
      label: `${explainExpression(toDisplay(toEngine(item) ?? ''), '')?.math ?? ''}`,
      hint: ' ',
    }))
    return (
      <Select
        className={`tk tk-${role}`}
        value={value}
        placeholder={placeholder}
        options={[...options, ...actions.filter((item) => item.group === expressionGroup), ...unwrap, ...actions.filter((item) => item.group === actionGroup)]}
        onChange={(next) => (next.startsWith(`${ACT}keep:`) ? onChange(kept[Number(next.slice(6))]) : next.startsWith(ACT) ? onChange(makeNode(next.slice(1) as Kind, node)) : onPick(next))}
      />
    )
  }

  const word = (role: string, label: string) => token(role, '#', [{ value: '#', label }], () => {})

  function slot(index: number, target: Node, change: (next: Node) => Node, nextWant: Want, nextKinds: Kind[], nextNumeric?: boolean) {
    return <FormulaSlot path={[...path, index]} picked={picked} onFocusPath={onFocusPath} node={target} want={nextWant} kinds={nextKinds} numeric={nextNumeric} columns={columns} onChange={(next) => onChange(change(next))} />
  }

  switch (node.k) {
    case 'empty':
      return token('empty', '', kinds.includes('col') ? columnOptions : [], (name) => onChange({ k: 'col', name }), '…')
    case 'col': {
      const known = columnOptions.some((option) => option.value === node.name)
      const options = known || node.name === '' ? columnOptions : [{ value: node.name, label: node.name, group: columnGroup }, ...columnOptions]
      return token('col', node.name, options, (name) => onChange({ k: 'col', name }), t('chọn cột', 'pick a column'))
    }
    case 'num':
    case 'str': {
      const text = node.k === 'str'
      return (
        <span className="tk-lit">
          {text && '“'}
          <input
            value={node.value}
            style={{ width: `${Math.max(node.value.length, 3) + 1}ch` }}
            inputMode={text ? 'text' : 'decimal'}
            aria-label={names[node.k]}
            aria-invalid={!text && !NUMBER_PATTERN.test(node.value.trim())}
            onChange={(event) => onChange({ k: node.k, value: event.target.value })}
          />
          {text && '”'}
          {word('more', '⋯')}
        </span>
      )
    }
    case 'bool':
      return token('lit-word', String(node.value), [{ value: 'true', label: t('đúng', 'true') }, { value: 'false', label: t('sai', 'false') }], (next) => onChange({ k: 'bool', value: next === 'true' }))
    case 'null':
      return word('lit-word', t('trống', 'empty'))
    case 'bin':
    case 'cmp': {
      const [first, second] = node.k === 'bin' ? [node.left, node.right] : node.operands
      const nextKinds: Kind[] = node.k === 'bin' ? ['col', 'num', 'bin', 'when', 'agg'] : VALUES
      const side = (target: Node, right: boolean) => {
        const child = slot(
          right ? 1 : 0,
          target,
          (next) => (node.k === 'bin' ? { ...node, [right ? 'right' : 'left']: next } : { ...node, operands: right ? [first, next] : [next, second] }),
          'value',
          nextKinds,
          node.k === 'bin',
        )
        if (isBlock(target)) return <div className="fx-block">{child}</div>
        const wrap = precedence(target) < precedence(node) || (right && precedence(target) === precedence(node))
        return wrap ? (
          <span className="fx-line">
            ({child})
          </span>
        ) : (
          child
        )
      }
      const operator =
        node.k === 'bin'
          ? token('op', node.op, [['+', '+'], ['-', '−'], ['*', '×'], ['/', '÷'], ['%', t('chia dư', 'mod')]].map(([value, label]) => ({ value, label })), (op) => onChange({ ...node, op: op as BinOp }))
          : token(
              'op',
              node.ops[0],
              [
                ['==', t('là', 'is')],
                ['!=', t('khác', 'is not')],
                ['>', t('lớn hơn', 'is over')],
                ['>=', t('từ', 'is at least')],
                ['<', t('nhỏ hơn', 'is under')],
                ['<=', t('tối đa', 'is at most')],
              ].map(([value, label]) => ({ value, label, symbol: COMPARE_LABELS[value as CompareOp] })),
              (op) => onChange({ ...node, ops: [op as CompareOp] }),
            )
      return (
        <span className="fx-line">
          {side(first, false)}
          {operator}
          {side(second, true)}
        </span>
      )
    }
    case 'agg': {
      const labels: Record<AggFn, string> = {
        sum: t('tổng', 'sum'),
        mean: t('trung bình', 'average'),
        min: t('nhỏ nhất', 'minimum'),
        max: t('lớn nhất', 'maximum'),
        median: t('trung vị', 'median'),
        std: t('độ lệch chuẩn', 'std deviation'),
        count: t('số ô có giá trị', 'count'),
        len: t('số dòng', 'row count'),
        first: t('giá trị đầu', 'first'),
        last: t('giá trị cuối', 'last'),
      }
      return (
        <span className="fx-line">
          {token('op', node.fn, Object.entries(labels).map(([value, label]) => ({ value, label })), (fn) => onChange({ ...node, fn: fn as AggFn }))}
          {t('của', 'of')}
          {slot(0, node.arg, (arg) => ({ ...node, arg }), 'value', ['col', 'bin'], !['count', 'len', 'first', 'last', 'min', 'max'].includes(node.fn))}
        </span>
      )
    }
    case 'not':
      return (
        <span className="fx-line">
          {word('key', t('không phải', 'not'))}
          {slot(0, node.arg, (arg) => ({ ...node, arg }), 'cond', COND_KINDS)}
        </span>
      )
    case 'logic':
    case 'when': {
      const remove = (onClick: () => void) => (
        <button type="button" className="fx-x" aria-label={t('Xóa dòng', 'Remove line')} onClick={onClick}>
          ×
        </button>
      )
      const add = (label: string, onClick: () => void) => (
        <button type="button" className="cols-link kv-add" onClick={onClick}>
          + {label}
        </button>
      )
      let lines: ReactNode
      if (node.k === 'logic') {
        const joiners = [
          { value: 'and', label: t('và', 'and') },
          { value: 'or', label: t('hoặc', 'or') },
        ]
        lines = (
          <>
            {node.args.map((arg, index) => (
              <div className="fx-line" key={index}>
                {index > 0 && token('key', node.op, joiners, (op) => onChange({ ...node, op: op as 'and' | 'or' }))}
                {slot(index, arg, (next) => ({ ...node, args: node.args.map((item, i) => (i === index ? next : item)) }), 'cond', COND_KINDS)}
                {node.args.length > 1 && remove(() => onChange({ ...node, args: node.args.filter((_, i) => i !== index) }))}
              </div>
            ))}
            {add(t('điều kiện', 'condition'), () => onChange({ ...node, args: [...node.args, { k: 'empty' }] }))}
          </>
        )
      } else {
        lines = (
          <>
            {node.branches.map((branch, index) => {
              const patch = (change: Partial<typeof branch>) => ({ ...node, branches: node.branches.map((item, i) => (i === index ? { ...item, ...change } : item)) })
              return (
                <div className="fx-line" key={index}>
                  {word('key', index === 0 ? t('nếu', 'if') : t('còn nếu', 'else if'))}
                  {slot(index * 2, branch.cond, (cond) => patch({ cond }), 'cond', COND_KINDS)}
                  <b>{t('thì', 'then')}</b>
                  {slot(index * 2 + 1, branch.then, (then) => patch({ then }), 'value', VALUES)}
                  {node.branches.length > 1 && remove(() => onChange({ ...node, branches: node.branches.filter((_, i) => i !== index) }))}
                </div>
              )
            })}
            {node.otherwise && (
              <div className="fx-line">
                <b>{t('còn lại', 'otherwise')}</b>
                {slot(node.branches.length * 2, node.otherwise, (otherwise) => ({ ...node, otherwise }), 'value', VALUES)}
                {remove(() => onChange({ ...node, otherwise: null }))}
              </div>
            )}
            <div className="fx-line">
              {add(t('trường hợp', 'case'), () => onChange({ ...node, branches: [...node.branches, { cond: { k: 'empty' }, then: { k: 'empty' } }] }))}
              {!node.otherwise && add(t('còn lại', 'otherwise'), () => onChange({ ...node, otherwise: { k: 'empty' } }))}
            </div>
          </>
        )
      }
      return <div className={`fx-lines${want === 'cond' ? ' cond' : ''}`}>{lines}</div>
    }
    default:
      return null
  }
}
