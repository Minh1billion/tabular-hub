const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
const LEGACY_TOKEN_STORAGE_KEY = 'tabular_hub_access_token'

if (typeof window !== 'undefined') {
  try {
    window.localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY)
  } catch {
    /* storage unavailable */
  }
}

export class ApiError extends Error {
  status: number
  data: Record<string, unknown> | null

  constructor(status: number, message: string, data: Record<string, unknown> | null = null) {
    super(message)
    this.status = status
    this.data = data
  }

  get code(): string | null {
    return typeof this.data?.code === 'string' ? this.data.code : null
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {}
  if (options.body) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })

  if (response.status === 204) {
    return undefined as T
  }

  const data = await response.json().catch(() => null)

  if (!response.ok) {
    throw new ApiError(response.status, data?.detail ?? 'Something went wrong', data)
  }

  return data as T
}

export const apiClient = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
}

export function wsUrl(path: string) {
  const url = new URL(`${API_URL.replace(/^http/, 'ws')}${path}`)
  return url.toString()
}

export function oauthLoginUrl(provider: 'google' | 'github') {
  return `${API_URL}/auth/${provider}/login`
}