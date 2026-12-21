import { useEffect, useState } from 'react'
import { ChevronIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { Cell, ExampleTable, LegendKey, NodeExampleData, TableMarks, diffExample } from '../lib/exampleDiff'
import { paramLabel, portLabel } from '../lib/nodeMeta'

let cache: Promise<Record<string, NodeExampleData>> | null = null

function loadExamples() {
  cache ??= import('../lib/examples.json').then((module) => module.default as unknown as Record<string, NodeExampleData>)
  return cache
}

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(formatValue).join(', ')
  if (value !== null && typeof value === 'object') {
    return Object.entries(value)
      .map(([key, entry]) => `${key} → ${formatValue(entry)}`)
      .join(', ')
  }
  return String(value)
}

function CellValue({ value }: { value: Cell }) {
  if (value === null) return <em>null</em>
  return <>{Array.isArray(value) ? `[${value.join(', ')}]` : String(value)}</>
}

function Table({ title, table, marks }: { title: string; table: ExampleTable; marks: TableMarks }) {
  return (
    <figure className="ex-table">
      <figcaption>{title}</figcaption>
      <div className="thin-scrollbar">
        <table>
          <thead>
            <tr>
              {table.cols.map((name, i) => (
                <th key={name} className={marks.head[i] || undefined}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, y) => (
              <tr key={y} className={marks.rows[y] || undefined}>
                {row.map((value, i) => (
                  <td key={i} className={marks.cells[y][i] || undefined}>
                    <CellValue value={value} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

export function NodeExample({ type }: { type: string }) {
  const { t } = useLocale()
  const [example, setExample] = useState<NodeExampleData | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let alive = true
    setExample(null)
    loadExamples()
      .then((all) => alive && setExample(all[type] ?? null))
      .catch(() => {
        cache = null
      })
    return () => {
      alive = false
    }
  }, [type])

  if (!example) return null

  const legends: Record<LegendKey, string> = {
    removed: t('Bị loại', 'Removed'),
    sameRow: t('Cùng màu là cùng một dòng', 'Same colour, same row'),
    sameGroup: t('Cùng màu là cùng một nhóm', 'Same colour, same group'),
    aggregated: t('Đã tổng hợp', 'Aggregated'),
    sameSource: t('Cùng màu là cùng dòng gốc', 'Same colour, same source row'),
    first: t('Từ đầu vào 1', 'From input 1'),
    second: t('Từ đầu vào 2', 'From input 2'),
    joinKey: t('Khóa nối', 'Join key'),
    joined: t('Cột được nối vào', 'Joined column'),
    added: t('Thêm mới', 'Added'),
    changed: t('Thay đổi', 'Changed'),
  }
  const diff = diffExample(type, example)
  const params = Object.entries(example.params)

  return (
    <section className="ex">
      <button type="button" className="insp-more-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <ChevronIcon className={cn('chev', open && 'open')} />
        <span>{t('Ví dụ minh họa', 'Example')}</span>
      </button>
      {open && (
        <div className="ex-body">
          {params.length > 0 && (
            <dl className="ex-params">
              {params.map(([name, value]) => (
                <div key={name}>
                  <dt>{paramLabel(type, name)}</dt>
                  <dd>{formatValue(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {example.in.map((table, i) => (
            <Table
              key={i}
              title={example.in.length > 1 ? portLabel(type === 'join' ? ['left', 'right'][i] : `${t('đầu vào', 'input')} ${i + 1}`) : t('Đầu vào', 'Input')}
              table={table}
              marks={diff.ins[i]}
            />
          ))}
          <span className="ex-arrow" aria-hidden="true">
            ↓
          </span>
          <Table title={t('Đầu ra', 'Output')} table={example.out} marks={diff.out} />
          {diff.legend.length > 0 && (
            <ul className="ex-legend">
              {diff.legend.map(([mark, key]) => (
                <li key={key}>
                  <i className={mark} />
                  {legends[key]}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
