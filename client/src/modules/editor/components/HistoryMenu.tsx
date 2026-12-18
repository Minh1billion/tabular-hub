import { KeyboardEvent, useEffect, useRef, useState } from 'react'
import { IconButton } from '@/shared/components/ui/IconButton'
import { HistoryIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { formatAbsolute, formatRelative } from '@/modules/workspace/lib/activity'
import { HistoryVersion } from '../lib/historyDiff'

interface HistoryMenuProps {
  getVersions: () => HistoryVersion[]
  onJump: (index: number) => void
}

export function HistoryMenu({ getVersions, onJump }: HistoryMenuProps) {
  const { t } = useLocale()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const currentRef = useRef<HTMLButtonElement>(null)
  const versions = open ? getVersions().reverse() : []
  const steps = Math.max(0, versions.length - 1)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    if (!open) return
    currentRef.current?.focus()
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [open])

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault()
    event.stopPropagation()
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div ref={wrapRef} className="hist" role="presentation" onKeyDown={onKeyDown}>
      <IconButton
        ref={triggerRef}
        className="hist-trigger"
        active={open}
        tip={t('Lịch sử thay đổi', 'Change history')}
        tipSide="bottom"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <HistoryIcon className="w-4 h-4" />
      </IconButton>

      {open && (
        <div className="hist-pop nowheel nopan" role="dialog" aria-label={t('Lịch sử thay đổi', 'Change history')}>
          <div className="hist-head">
            <span>{t('Lịch sử thay đổi', 'Change history')}</span>
            <small>{t(`${steps} bước`, steps === 1 ? '1 step' : `${steps} steps`)}</small>
          </div>
          {steps === 0 ? (
            <p className="hist-empty">{t('Chưa có thay đổi nào. Mọi chỉnh sửa trên canvas sẽ xuất hiện ở đây.', 'No changes yet. Edits you make on the canvas will show up here.')}</p>
          ) : (
            <ul className="hist-list thin-scrollbar">
              {versions.map((version) => (
                <li key={version.index}>
                  <button
                    ref={version.status === 'current' ? currentRef : undefined}
                    type="button"
                    className={cn('hist-item', version.status)}
                    aria-current={version.status === 'current' ? 'step' : undefined}
                    title={formatAbsolute(version.at)}
                    onClick={() => onJump(version.index)}
                  >
                    <i className="hist-dot" aria-hidden="true" />
                    <span className="hist-label">{version.label}</span>
                    {version.status === 'future' && <span className="hist-tag">{t('Làm lại', 'Redo')}</span>}
                    {version.status === 'current' && <span className="hist-tag now">{t('Hiện tại', 'Now')}</span>}
                    <time className="hist-time" dateTime={new Date(version.at).toISOString()}>
                      {formatRelative(version.at)}
                    </time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
