import { cn } from '@/shared/lib/cn'
import { Locale } from '@/shared/lib/i18n'
import { useLocale } from '@/shared/hooks/useLocale'

const OPTIONS: { value: Locale; code: string; label: string }[] = [
  { value: 'vi', code: 'VI', label: 'Tiếng Việt' },
  { value: 'en', code: 'EN', label: 'English' },
]

interface LanguageToggleProps {
  compact?: boolean
  className?: string
}

export function LanguageToggle({ compact = false, className }: LanguageToggleProps) {
  const { locale, setLocale, t } = useLocale()

  if (compact) {
    const index = OPTIONS.findIndex((option) => option.value === locale)
    const current = OPTIONS[index] ?? OPTIONS[0]
    const next = OPTIONS[(index + 1) % OPTIONS.length]
    const aria = t(
      `Ngôn ngữ: ${current.label}. Chuyển sang ${next.label}`,
      `Language: ${current.label}. Switch to ${next.label}`,
    )
    return (
      <div className={cn('segmented lang-seg', className)}>
        <button type="button" className="on" aria-label={aria} title={aria} onClick={() => setLocale(next.value)}>
          {current.code}
        </button>
      </div>
    )
  }

  return (
    <div className={cn('segmented lang-seg', className)} role="radiogroup" aria-label={t('Ngôn ngữ', 'Language')}>
      {OPTIONS.map(({ value, code, label }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={locale === value}
          aria-label={label}
          title={label}
          className={cn(locale === value && 'on')}
          onClick={() => setLocale(value)}
        >
          {code}
        </button>
      ))}
    </div>
  )
}
