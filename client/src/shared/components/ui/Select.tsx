import { Fragment, KeyboardEvent, ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { CheckIcon, ChevronIcon, SearchIcon } from './icons'

export interface SelectOption {
  value: string
  label: string
  icon?: ReactNode
  hint?: ReactNode
  /** Shown (and searchable) in the open menu only, never in the closed trigger. */
  symbol?: string
  /** Consecutive options sharing a group are listed under one subtitle. */
  group?: string
}

interface SelectProps {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  emptyText?: string
  searchable?: boolean
  loading?: boolean
  onEmptyOpen?: () => void
  disabled?: boolean
  className?: string
  ariaLabel?: string
}

interface MenuPosition {
  left: number
  width: number
  top?: number
  bottom?: number
  maxHeight: number
}

const MENU_MAX = 260
const MENU_MIN_WITH_HINT = 240
const GAP = 6
const EDGE = 8

export function Select({ value, options, onChange, placeholder, emptyText, searchable, loading, onEmptyOpen, disabled, className, ariaLabel }: SelectProps) {
  const { t } = useLocale()
  const resolvedPlaceholder = placeholder ?? t('Chọn…', 'Select…')
  const resolvedEmptyText = emptyText ?? t('Không có tùy chọn', 'No options')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState<MenuPosition | null>(null)

  const showSearch = searchable ?? options.length > 6
  const selected = options.find((option) => option.value === value)
  const missing = value !== '' && !selected

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? options.filter((option) => option.label.toLowerCase().includes(q) || Boolean(option.symbol?.includes(q))) : options
  }, [options, query])

  function close(refocus = false) {
    setOpen(false)
    setQuery('')
    if (refocus) triggerRef.current?.focus()
  }

  function openMenu() {
    if (onEmptyOpen && !loading && options.length === 0) {
      onEmptyOpen()
      return
    }
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    const below = window.innerHeight - rect.bottom - GAP - EDGE
    const above = rect.top - GAP - EDGE
    const up = below < Math.min(MENU_MAX, 160) && above > below
    const maxHeight = Math.min(MENU_MAX, up ? above : below)
    const width = options.some((option) => option.hint) ? Math.max(rect.width, MENU_MIN_WITH_HINT) : rect.width
    const left = Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE))
    setPosition(
      up
        ? { left, width, bottom: window.innerHeight - rect.top + GAP, maxHeight }
        : { left, width, top: rect.bottom + GAP, maxHeight },
    )
    setActive(Math.max(0, options.findIndex((option) => option.value === value)))
    setOpen(true)
  }

  function choose(option: SelectOption) {
    onChange(option.value)
    close(true)
  }

  useLayoutEffect(() => {
    if (!open) return
    if (showSearch) searchRef.current?.focus()
    else menuRef.current?.focus()
  }, [open, showSearch])

  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active, visible])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      close()
    }
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) close()
    }
    const onResize = () => close()
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  function onTriggerKey(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu()
    }
  }

  function onMenuKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => Math.min(visible.length - 1, i + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActive(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActive(Math.max(0, visible.length - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const option = visible[active]
      if (option) choose(option)
    } else if (event.key === 'Tab') {
      close()
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={cn('sel-trigger', open && 'open', missing && 'missing', className)}
        aria-label={ariaLabel}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onTriggerKey}
      >
        {selected?.icon && <span className="sel-ico">{selected.icon}</span>}
        <span className={cn('sel-val', !value && 'ph')}>{selected?.label ?? (value || resolvedPlaceholder)}</span>
        {selected?.hint && <span className="sel-hint">{selected.hint}</span>}
        {missing && <span className="sel-flag">{t('thiếu', 'missing')}</span>}
        <ChevronIcon className="sel-chev" />
      </button>

      {open &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            tabIndex={-1}
            role="listbox"
            className="sel-menu"
            style={{ left: position.left, width: position.width, top: position.top, bottom: position.bottom, maxHeight: position.maxHeight }}
            onKeyDown={onMenuKey}
          >
            {showSearch && (
              <div className="sel-search">
                <SearchIcon />
                <input
                  ref={searchRef}
                  value={query}
                  placeholder={t('Tìm kiếm…', 'Search…')}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setActive(0)
                  }}
                />
              </div>
            )}
            <div ref={listRef} className="sel-list" role="listbox">
              {loading && <div className="sel-empty">{t('Đang tải…', 'Loading…')}</div>}
              {!loading && visible.length === 0 && <div className="sel-empty">{query ? t(`Không khớp với “${query}”`, `No match for “${query}”`) : resolvedEmptyText}</div>}
              {!loading &&
                visible.map((option, index) => (
                  <Fragment key={option.value}>
                    {option.group && option.group !== visible[index - 1]?.group && (
                      <div className="sel-group" role="presentation">
                        {option.group}
                      </div>
                    )}
                    <div
                      role="option"
                      tabIndex={-1}
                      aria-selected={option.value === value}
                      data-index={index}
                      data-value={option.value.replace('\u0000', '@')}
                      className={cn('sel-opt', index === active && 'active', option.value === value && 'on')}
                      onMouseMove={() => active !== index && setActive(index)}
                      onClick={() => choose(option)}
                    >
                      {option.icon && <span className="sel-ico">{option.icon}</span>}
                      <span className="sel-txt">{option.label}</span>
                      {option.symbol && <span className="sel-sym">{option.symbol}</span>}
                      {option.hint && <span className="sel-hint">{option.hint}</span>}
                      {option.value === value && <CheckIcon className="sel-check" />}
                    </div>
                  </Fragment>
                ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
