export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

const listeners = new Set<() => void>()

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
  } catch {
    return 'system'
  }
}

let preference: ThemePreference = readPreference()

export function systemPrefersDark() {
  return window.matchMedia(DARK_QUERY).matches
}

export function resolveTheme(value: ThemePreference): ResolvedTheme {
  if (value === 'system') return systemPrefersDark() ? 'dark' : 'light'
  return value
}

function notify() {
  listeners.forEach((listener) => listener())
}

function apply() {
  const resolved = resolveTheme(preference)
  const root = document.documentElement
  root.dataset.theme = resolved
  root.style.colorScheme = resolved
  const background = getComputedStyle(root).getPropertyValue('--bg').trim()
  if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
}

export function getPreference() {
  return preference
}

export function setPreference(next: ThemePreference) {
  preference = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    return
  } finally {
    apply()
    notify()
  }
}

export function subscribeTheme(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function subscribeSystem(listener: () => void) {
  const query = window.matchMedia(DARK_QUERY)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

export function initTheme() {
  apply()
  window.matchMedia(DARK_QUERY).addEventListener('change', () => {
    if (preference !== 'system') return
    apply()
    notify()
  })
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    preference = readPreference()
    apply()
    notify()
  })
}
