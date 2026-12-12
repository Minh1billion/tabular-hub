export interface TourBaseline {
  nodes: string[]
  resources: string[]
}

const key = (workspaceId: string) => `tour.baseline:${workspaceId}`

export function loadBaseline(workspaceId: string): TourBaseline | null {
  try {
    const raw = sessionStorage.getItem(key(workspaceId))
    return raw ? (JSON.parse(raw) as TourBaseline) : null
  } catch {
    return null
  }
}

export function saveBaseline(workspaceId: string, baseline: TourBaseline) {
  try {
    sessionStorage.setItem(key(workspaceId), JSON.stringify(baseline))
  } catch {
    return
  }
}

export function clearBaseline(workspaceId: string) {
  try {
    sessionStorage.removeItem(key(workspaceId))
  } catch {
    return
  }
}
