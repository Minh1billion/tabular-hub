import { Fragment } from 'react'
import { useLocale } from '@/shared/hooks/useLocale'
import { formatCombo } from '@/modules/editor/shortcuts'

export function KeyCaps({ combo }: { combo: string }) {
  return (
    <span className="gd-combo">
      {formatCombo(combo).map((key, index) => (
        <kbd key={`${key}-${index}`}>{key}</kbd>
      ))}
    </span>
  )
}

export function KeyAlternatives({ combos }: { combos: readonly string[] }) {
  const { t } = useLocale()
  return (
    <span className="gd-keys-alt">
      {combos.map((combo, index) => (
        <Fragment key={combo}>
          {index > 0 && <em>{t('hoặc', 'or')}</em>}
          <KeyCaps combo={combo} />
        </Fragment>
      ))}
    </span>
  )
}
