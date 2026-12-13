import { useState } from 'react'
import { AlertIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { NodeSchema } from '../../types'
import { inputColumns } from '../lib/params'
import { ColumnChange, ColumnDiff, diffSchema, listSchema, schemaPanelState, shortDtype } from '../lib/schemaDiff'

interface SchemaDiffProps {
  schema?: NodeSchema
  inPorts?: string[] | null
  failed: boolean
  loading: boolean
  stale: boolean
}

const MARKS: Record<ColumnChange, string> = { added: '+', removed: '\u2212', changed: '~', same: '' }

function Row({ row }: { row: ColumnDiff }) {
  const { t } = useLocale()
  const labels: Record<ColumnChange, string> = {
    added: t('Cột mới', 'Added'),
    removed: t('Bị bỏ', 'Removed'),
    changed: t('Đổi kiểu', 'Type changed'),
    same: t('Giữ nguyên', 'Unchanged'),
  }
  const type = row.change === 'changed' && row.from ? `${shortDtype(row.from)} \u2192 ${shortDtype(row.dtype)}` : shortDtype(row.dtype)
  const title = row.change === 'changed' && row.from ? `${row.from} \u2192 ${row.dtype}` : row.dtype

  return (
    <li className={cn('sd-row', row.change)}>
      <span className="sd-mark" aria-hidden="true">
        {MARKS[row.change]}
      </span>
      <span className="sd-sr">{labels[row.change]}</span>
      <span className="sd-name">{row.name}</span>
      <span className="sd-type" title={title}>
        {type}
      </span>
    </li>
  )
}

export function SchemaDiff({ schema, inPorts, failed, loading, stale }: SchemaDiffProps) {
  const { t } = useLocale()
  const inputs = inputColumns(schema, undefined, inPorts)
  const state = schemaPanelState(schema, inputs, failed)
  const [showSame, setShowSame] = useState(false)
  const plural = (count: number) => (count === 1 ? '' : 's')

  if (state === 'none') {
    return loading ? (
      <section className="sd" aria-busy="true">
        <p className="sd-empty">{t('Đang suy luận cột…', 'Inferring columns…')}</p>
      </section>
    ) : null
  }

  const title = <h4>{t('Cột ở đầu ra', 'Output columns')}</h4>

  if (state === 'waiting') {
    return (
      <section className={cn('sd', stale && 'stale')} aria-busy={stale}>
        <header className="sd-head">{title}</header>
        <p className="sd-empty">{t('Chờ node phía trước hợp lệ để biết cột đầu ra.', 'Waiting for the previous step to be valid.')}</p>
      </section>
    )
  }

  if (state === 'failed') {
    return (
      <section className={cn('sd', stale && 'stale')} aria-busy={stale}>
        <header className="sd-head">{title}</header>
        <p className="sd-fail">
          <AlertIcon />
          <span>
            {t('Chưa suy luận được cột đầu ra. Kiểm tra lại cấu hình của node này.', 'Could not work out the output columns. Check this step’s settings.')}
            {inputs.length > 0 && ` ${t(`Đầu vào có ${inputs.length} cột.`, `The input has ${inputs.length} column${plural(inputs.length)}.`)}`}
          </span>
        </p>
      </section>
    )
  }

  const output = schema?.output ?? []
  const result = state === 'source' ? listSchema(output) : diffSchema(inputs, output)
  const changes = result.rows.filter((row) => row.change !== 'same')
  const unchanged = result.rows.filter((row) => row.change === 'same')
  const expanded = state === 'source' || showSame
  const visible = expanded ? result.rows : changes
  const untouched = changes.length === 0

  return (
    <section className={cn('sd', stale && 'stale')} aria-busy={stale}>
      <header className="sd-head">
        {title}
        {changes.length > 0 && (
          <span className="sd-counts">
            {result.added > 0 && <span className="added">+{result.added}</span>}
            {result.removed > 0 && <span className="removed">{`\u2212${result.removed}`}</span>}
            {result.changed > 0 && <span className="changed">~{result.changed}</span>}
          </span>
        )}
      </header>
      <p className="sd-sum">
        {state === 'source'
          ? t(`${output.length} cột`, `${output.length} column${plural(output.length)}`)
          : t(`${inputs.length} cột vào → ${output.length} cột ra`, `${inputs.length} in → ${output.length} out`)}
        {state === 'ready' && untouched && ` · ${t('không đổi cột nào', 'no column changes')}`}
      </p>
      {visible.length > 0 && (
        <ul className="sd-list thin-scrollbar">
          {visible.map((row) => (
            <Row key={`${row.change}:${row.name}`} row={row} />
          ))}
        </ul>
      )}
      {state === 'ready' && unchanged.length > 0 && (
        <button type="button" className="sd-toggle" aria-expanded={showSame} onClick={() => setShowSame((open) => !open)}>
          {showSame ? t('Ẩn cột giữ nguyên', 'Hide unchanged columns') : t(`Hiện ${unchanged.length} cột giữ nguyên`, `Show ${unchanged.length} unchanged column${plural(unchanged.length)}`)}
        </button>
      )}
    </section>
  )
}
