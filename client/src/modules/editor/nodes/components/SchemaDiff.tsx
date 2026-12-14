import { ReactNode, useRef, useState } from 'react'
import { AlertIcon, HistoryIcon, PanelIcon, TableIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { NodeSchema } from '../../types'
import { inputColumns } from '../lib/params'
import { ColumnChange, ColumnDiff, diffSchema, listSchema, schemaPanelState } from '../lib/schemaDiff'
import { ColumnsDrawer } from './ColumnsDrawer'
import { DtypeBadge } from './DtypeBadge'

interface SchemaDiffProps {
  schema?: NodeSchema
  inPorts?: string[] | null
  failed: boolean
  blocked?: boolean
  loading: boolean
  stale: boolean
}

const OPEN_KEY = 'inspector.columnsOpen'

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

function Mark({ change }: { change: ColumnChange }) {
  return (
    <svg className="sd-mark" viewBox="0 0 10 10" aria-hidden="true">
      {change === 'added' && <circle cx="5" cy="5" r="4" fill="currentColor" />}
      {change === 'removed' && <circle cx="5" cy="5" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.2 1.6" />}
      {change === 'changed' && (
        <>
          <circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <path d="M5 1.5A3.5 3.5 0 0 1 5 8.5Z" fill="currentColor" />
        </>
      )}
    </svg>
  )
}

function Row({ row }: { row: ColumnDiff }) {
  const { t } = useLocale()
  const labels: Record<ColumnChange, string> = {
    added: t('Cột mới', 'Added'),
    removed: t('Bị bỏ', 'Removed'),
    changed: t('Đổi kiểu', 'Type changed'),
    same: t('Giữ nguyên', 'Unchanged'),
  }

  return (
    <li className={cn('sd-row', row.change)}>
      <span className="sd-name">{row.name}</span>
      <span className="sd-sr">{labels[row.change]}</span>
      <span className="sd-types">
        {row.change === 'changed' && row.from && (
          <span className="sd-from">
            <DtypeBadge column={{ name: row.name, dtype: row.from, group: row.fromGroup ?? '' }} />
          </span>
        )}
        <DtypeBadge column={{ name: row.name, dtype: row.dtype, group: row.group }} />
      </span>
    </li>
  )
}

export function SchemaDiff({ schema, inPorts, failed, blocked = false, loading, stale }: SchemaDiffProps) {
  const { t } = useLocale()
  const inputs = inputColumns(schema, undefined, inPorts)
  const base = schemaPanelState(schema, inputs, failed)
  const state = blocked && base === 'failed' ? 'waiting' : base
  const [open, setOpen] = useState(readOpen)
  const trigger = useRef<HTMLButtonElement>(null)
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

  const title = t('Cột ở đầu ra', 'Output columns')
  let meta: ReactNode
  let body: ReactNode

  if (state === 'waiting') {
    const text = blocked
      ? t('Hoàn tất thiết lập để xem cột đầu ra.', 'Finish the settings to see the output columns.')
      : t('Chờ node phía trước hợp lệ để biết cột đầu ra.', 'Waiting for the previous step to be valid.')
    meta = (
      <span className="sd-flag tip-host" data-tip={text} data-side="top">
        <HistoryIcon />
        {t('Chờ', 'Waiting')}
      </span>
    )
    body = <p className="sd-empty">{text}</p>
  } else if (state === 'failed') {
    const full = `${t('Chưa suy luận được cột đầu ra. Kiểm tra lại cấu hình của node này.', 'Could not work out the output columns. Check this step’s settings.')}${
      inputs.length > 0 ? ` ${t(`Đầu vào có ${inputs.length} cột.`, `The input has ${inputs.length} column${plural(inputs.length)}.`)}` : ''
    }`
    meta = (
      <span className="sd-flag warn tip-host" data-tip={full} data-side="top">
        <AlertIcon />
        {t('Lỗi', 'Error')}
      </span>
    )
    body = (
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
    )
  } else {
    const output = schema?.output ?? []
    const result = state === 'source' ? listSchema(output) : diffSchema(inputs, output)
    const touched = result.added + result.removed + result.changed > 0
    meta = touched ? (
      <span className="sd-counts">
        {(['added', 'changed', 'removed'] as const).map(
          (change) =>
            result[change] > 0 && (
              <span key={change} className={change}>
                <Mark change={change} />
                {result[change]}
              </span>
            ),
        )}
      </span>
    ) : (
      <span className="sd-total">
        <TableIcon />
        {output.length}
      </span>
    )
    body = (
      <ul className="sd-list">
        {result.rows.map((row) => (
          <Row key={`${row.change}:${row.name}`} row={row} />
        ))}
      </ul>
    )
  }

  return (
    <section className={cn('sd', stale && 'stale')} aria-busy={stale}>
      <button ref={trigger} type="button" className={cn('sd-trigger', open && 'on')} aria-expanded={open} onClick={toggle}>
        <PanelIcon className="sd-panel" />
        <span className="sd-title">{title}</span>
        <span className="sd-meta">{meta}</span>
      </button>
      {open && (
        <ColumnsDrawer anchor={trigger} title={title} meta={meta} stale={stale} onClose={toggle}>
          {body}
        </ColumnsDrawer>
      )}
    </section>
  )
}
