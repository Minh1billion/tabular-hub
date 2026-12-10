import { dateLocale, getLocale, tr } from '@/shared/lib/i18n'
import { WorkspaceListItem } from '../types'

export type WorkspaceSort = 'recent' | 'name'

const ACCESSED_STORAGE_KEY = 'tabular-hub:workspaces:accessed'

function readAccessedMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(ACCESSED_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function touchWorkspace(workspaceId: string): void {
  if (!workspaceId) return
  try {
    const map = readAccessedMap()
    map[workspaceId] = Date.now()
    localStorage.setItem(ACCESSED_STORAGE_KEY, JSON.stringify(map))
  } catch {
  }
}

export function lastAccessedAt(workspaceId: string): number {
  const map = readAccessedMap()
  return map[workspaceId] ?? 0
}

export function lastActivityAt(workspace: WorkspaceListItem): number {
  const edited = new Date(workspace.updated_at ?? workspace.created_at).getTime()
  const ran = workspace.last_run ? new Date(workspace.last_run.created_at).getTime() : 0
  const accessed = lastAccessedAt(workspace.id)
  return Math.max(edited, ran, accessed)
}

export function sortWorkspaces(workspaces: WorkspaceListItem[], sort: WorkspaceSort): WorkspaceListItem[] {
  const sorted = [...workspaces]
  if (sort === 'name') {
    sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
  } else {
    sorted.sort((a, b) => lastActivityAt(b) - lastActivityAt(a))
  }
  return sorted
}

const RELATIVE_VI = new Intl.RelativeTimeFormat('vi', { numeric: 'auto' })
const RELATIVE_EN = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
  ['week', 4.35],
  ['month', 12],
  ['year', Infinity],
]

export function formatRelative(value: string | number, now = Date.now()): string {
  let delta = (new Date(value).getTime() - now) / 1000
  if (Math.abs(delta) < 45) return tr('vừa xong', 'just now')
  const formatter = getLocale() === 'vi' ? RELATIVE_VI : RELATIVE_EN
  for (const [unit, size] of STEPS) {
    if (Math.abs(delta) < size) return formatter.format(Math.round(delta), unit)
    delta /= size
  }
  return formatter.format(Math.round(delta), 'year')
}

export function formatAbsolute(value: string | number): string {
  return new Date(value).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function plural(count: number, word: string, viWord?: string): string {
  if (getLocale() === 'vi') return `${count} ${viWord ?? word}`
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

