import { ReactNode, useState } from 'react'
import { AlertIcon, CheckIcon, ChevronIcon, HistoryIcon, TableIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { NodeSchema } from '../../types'
import { inputColumns } from '../lib/params'
import { ColumnChange, ColumnDiff, diffSchema, listSchema, schemaPanelState, shortDtype } from '../lib/schemaDiff'

interface SchemaDiffProps {
  schema?: NodeSchema
  inPorts?: string[] | null
  failed: boolean
  blocked?: boolean
  loading: boolean
  stale: boolean
}

const OPEN_KEY = 'inspector.columnsOpen'
const MARKS: Record<ColumnChange, string> = { added: '+', removed: '\u2212', changed: '~', same: '' }

function readOpen() {
  try {
    return localStorage.getItem(OPEN_KEY) === 'true'
  } catch {
    return false
  }
}

function writeOpen(value: boolean) {
  try {
    localStorage.setItem(OPEN_KEY, String(value))
  } catch {
    return
  }
}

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

export function SchemaDiff({ schema, inPorts, failed, blocked = false, loading, stale }: SchemaDiffProps) {
  const { t } = useLocale()
  const inputs = inputColumns(schema, undefined, inPorts)
  const base = schemaPanelState(schema, inputs, failed)
  const state = blocked && base === 'failed' ? 'waiting' : base
  const [showSame, setShowSame] = useState(false)
  const [open, setOpen] = useState(readOpen)
  const plural = (count: number) => (count === 1 ? '' : 's')

  function toggle() {
    const next = !open
    setOpen(next)
    writeOpen(next)
  }

  if (state === 'none') {
    return loading ? (
      <section className="sd" aria-busy="true">
        <p className="sd-empty">{t('Đang suy luận cột…', 'Inferring columns…')}</p>
      </section>
    ) : null
  }

  const head = (meta: ReactNode) => (
    <header className="sd-head">
      <h4 className="sd-title">
        <button type="button" aria-expanded={open} onClick={toggle}>
          <ChevronIcon className={cn('chev', open && 'open')} />
          {t('Cột ở đầu ra', 'Output columns')}
        </button>
      </h4>
      <span className="sd-meta">{meta}</span>
    </header>
  )

  if (state === 'waiting') {
    const text = blocked
      ? t('Hoàn tất thiết lập để xem cột đầu ra.', 'Finish the settings to see the output columns.')
      : t('Chờ node phía trước hợp lệ để biết cột đầu ra.', 'Waiting for the previous step to be valid.')
    return (
      <section className={cn('sd', stale && 'stale')} aria-busy={stale}>
        {head(
          <span className="sd-flag tip-host" data-tip={text} data-side="top">
            <HistoryIcon />
            {t('Chờ', 'Waiting')}
          </span>,
        )}
        {open && <p className="sd-empty">{text}</p>}
      </section>
    )
  }

  if (state === 'failed') {
    const full = `${t('Chưa suy luận được cột đầu ra. Kiểm tra lại cấu hình của node này.', 'Could not work out the output columns. Check this step’s settings.')}${
      inputs.length > 0 ? ` ${t(`Đầu vào có ${inputs.length} cột.`, `The input has ${inputs.length} column${plural(inputs.length)}.`)}` : ''
    }`
    return (
      <section className={cn('sd', stale && 'stale')} aria-busy={stale}>
        {head(
          <span className="sd-flag warn tip-host" data-tip={full} data-side="top">
            <AlertIcon />
            {t('Lỗi', 'Error')}
          </span>,
        )}
        {open && (
          <>
            <p className="sd-fail tip-host" data-tip={full} data-side="top">
              <AlertIcon />
              <span>{t('Chưa suy ra được cột', 'Can’t infer columns')}</span>
            </p>
            {inputs.length > 0 && (
              <p className="sd-sum">
                <span className="sd-inline">
                  <TableIcon />
                  {t(`${inputs.length} cột vào`, `${inputs.length} input column${plural(inputs.length)}`)}
                </span>
              </p>
            )}
          </>
        )}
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
      {head(
        <>
          {changes.length > 0 && (
            <span className="sd-counts">
              {result.added > 0 && <span className="added">+{result.added}</span>}
              {result.removed > 0 && <span className="removed">{`\u2212${result.removed}`}</span>}
              {result.changed > 0 && <span className="changed">~{result.changed}</span>}
            </span>
          )}
          <span className="sd-total">
            <TableIcon />
            {output.length}
            <em>{t('cột', output.length === 1 ? 'col' : 'cols')}</em>
          </span>
        </>,
      )}
      {open && (
        <>
          {state === 'ready' && (
            <p className="sd-sum">
              <span>{t(`${inputs.length} cột vào → ${output.length} cột ra`, `${inputs.length} in → ${output.length} out`)}</span>
              {untouched && (
                <span className="sd-inline">
                  <CheckIcon />
                  {t('Không đổi', 'Unchanged')}
                </span>
              )}
            </p>
          )}
          {visible.length > 0 && (
            <ul className="sd-list thin-scrollbar">
              {visible.map((row) => (
                <Row key={`${row.change}:${row.name}`} row={row} />
              ))}
            </ul>
          )}
          {state === 'ready' && unchanged.length > 0 && (
            <button type="button" className="sd-toggle" aria-expanded={showSame} onClick={() => setShowSame((value) => !value)}>
              {showSame ? t('Ẩn cột giữ nguyên', 'Hide unchanged columns') : t(`Hiện ${unchanged.length} cột giữ nguyên`, `Show ${unchanged.length} unchanged column${plural(unchanged.length)}`)}
            </button>
          )}
        </>
      )}
    </section>
  )
}
