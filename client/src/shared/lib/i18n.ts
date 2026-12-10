export type Locale = 'vi' | 'en'

const STORAGE_KEY = 'locale'

const listeners = new Set<() => void>()

function readLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'vi' || stored === 'en' ? stored : 'vi'
  } catch {
    return 'vi'
  }
}

let currentLocale: Locale = readLocale()

function notify() {
  listeners.forEach((listener) => listener())
}

function apply() {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentLocale
  }
}

export function getLocale(): Locale {
  return currentLocale
}

export function setLocale(next: Locale) {
  if (currentLocale === next) return
  currentLocale = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Ignore storage errors in restricted environments
  } finally {
    apply()
    notify()
  }
}

export function subscribeLocale(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function tr<T>(vi: T, en: T, locale: Locale = currentLocale): T {
  return locale === 'vi' ? vi : en
}

export function dateLocale(locale: Locale = currentLocale): string {
  return locale === 'vi' ? 'vi-VN' : 'en-US'
}

export function initLocale() {
  apply()
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    currentLocale = readLocale()
    apply()
    notify()
  })
}
