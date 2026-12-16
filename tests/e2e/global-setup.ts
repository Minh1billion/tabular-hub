import { request } from '@playwright/test'
import { ACCESS_TOKEN, API_URL } from './support/env'
import { Api, E2E_PREFIX } from './support/api'

/** Fail early when the stack is not ready, and clear out workspaces left behind by an aborted earlier run. */
export default async function globalSetup() {
  if (!ACCESS_TOKEN) {
    throw new Error('Set E2E_ACCESS_TOKEN (see tests/README.md).')
  }

  const context = await request.newContext({
    baseURL: API_URL,
    extraHTTPHeaders: { Authorization: `Bearer ${ACCESS_TOKEN}` },
  })
  try {
    const health = await context.get('/health').catch(() => null)
    if (!health?.ok()) throw new Error(`API is not reachable at ${API_URL}`)

    const api = new Api(context)
    for (const workspace of await api.listWorkspaces()) {
      if (workspace.name.startsWith(E2E_PREFIX)) await api.deleteWorkspace(workspace.id)
    }
  } finally {
    await context.dispose()
  }
}
