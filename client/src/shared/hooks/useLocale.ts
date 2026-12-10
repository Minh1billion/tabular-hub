import { useCallback, useSyncExternalStore } from 'react'
import { Locale, dateLocale, getLocale, setLocale, subscribeLocale } from '@/shared/lib/i18n'

export type TranslateFn = <T>(vi: T, en: T) => T

export function useLocale() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => 'en' as Locale)
  const t: TranslateFn = useCallback(<T,>(vi: T, en: T): T => (locale === 'vi' ? vi : en), [locale])
  return {
    locale,
    isVi: locale === 'vi',
    dateLocale: dateLocale(locale),
    setLocale,
    t,
  }
}
