import { useSyncExternalStore } from 'react'
import { ResolvedTheme, getPreference, setPreference, subscribeSystem, subscribeTheme, systemPrefersDark } from '@/shared/lib/theme'

export function useTheme() {
  const preference = useSyncExternalStore(subscribeTheme, getPreference, () => 'system' as const)
  const systemDark = useSyncExternalStore(subscribeSystem, systemPrefersDark, () => false)
  const resolved: ResolvedTheme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference
  return { preference, resolved, setPreference }
}
