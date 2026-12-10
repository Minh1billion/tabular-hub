import { RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SearchIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { SchemaColumn } from '../../types'
import { DtypeBadge } from './DtypeBadge'

const GAP = 6
const EDGE = 8
const MAX_HEIGHT = 300

interface InsertPopoverProps {
  anchorRef: RefObject<HTMLElement>
  toggleRef: RefObject<HTMLElement>
  columns: SchemaColumn[]
  operators: string[]
  prefix: string | null
  layoutKey: string
  onColumn: (column: SchemaColumn) => void
  onOperator: (operator: string) => void
  onClose: () => void
}

export function InsertPopover({ anchorRef, toggleRef, columns, operators, prefix, layoutKey, onColumn, onOperator, onClose }: InsertPopoverProps) {
  const { t } = useLocale()
  const ref = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null)
  const needle = (prefix ?? query).toLowerCase()
  const shown = columns.filter((column) =>
    prefix === null ? column.name.toLowerCase().includes(needle) : column.name.toLowerCase().startsWith(needle),
  )

  useLayoutEffect(() => {
    const anchor = anchorRef.current?.getBoundingClientRect()
    const toggle = toggleRef.current?.getBoundingClientRect()
    if (!anchor || !toggle) return
    const below = window.innerHeight - toggle.bottom - GAP - EDGE
    const above = anchor.top - GAP - EDGE
    const up = below < MAX_HEIGHT && above > below
    setPosition({
      left: anchor.left,
      width: anchor.width,
      maxHeight: Math.min(MAX_HEIGHT, up ? above : below),
      ...(up ? { bottom: window.innerHeight - anchor.top + GAP } : { top: toggle.bottom + GAP }),
    })
  }, [anchorRef, toggleRef, layoutKey])

  useEffect(() => {
    const inside = (target: Node) => [ref, anchorRef, toggleRef].some((item) => item.current?.contains(target))
    const onDown = (event: MouseEvent) => !inside(event.target as Node) && onClose()
    const onScroll = (event: Event) => !ref.current?.contains(event.target as Node) && onClose()
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [anchorRef, toggleRef, onClose])

  if (!position) return null

  return createPortal(
    <div
      ref={ref}
      className="sel-menu expr-pop"
      style={position}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
    >
      <div className="expr-pop-ops" aria-label={t('Toán tử', 'Operators')}>
        {operators.map((operator) => (
          <button key={operator} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onOperator(operator)}>
            {operator}
          </button>
        ))}
      </div>
      {prefix === null && columns.length > 6 && (
        <div className="sel-search">
          <SearchIcon />
          <input value={query} placeholder={t('Tìm kiếm cột', 'Search columns')} onChange={(event) => setQuery(event.target.value)} />
        </div>
      )}
      <div className="sel-list" aria-label={t('Các cột', 'Columns')}>
        {shown.map((column, index) => (
          <button
            key={column.name}
            type="button"
            className={`sel-opt${prefix !== null && index === 0 ? ' active' : ''}`}
            title={`${column.name} (${column.dtype})`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onColumn(column)}
          >
            <span className="sel-txt">{column.name}</span>
            <span className="sel-hint">
              <DtypeBadge column={column} />
            </span>
          </button>
        ))}
        {shown.length === 0 && <div className="sel-empty">{t('Không có cột phù hợp', 'No matching column')}</div>}
      </div>
    </div>,
    document.body,
  )
}
