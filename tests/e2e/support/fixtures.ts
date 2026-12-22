import { test as base, expect, type Page } from '@playwright/test'
import { ACCESS_TOKEN, API_URL, BASE_URL } from './env'
import { Api, uniqueName, type WorkspaceInfo } from './api'
import { DATASET_KEY, SAMPLE_CSV } from './constants'

interface Fixtures {
  /** API client acting as the signed-in test user . */
  api: Api
  /** Whether the browser carries the session cookie. Set `test.use({ signedIn: false })` for anonymous tests. */
  signedIn: boolean
  /** A fresh, empty workspace that is deleted after the test. */
  workspace: WorkspaceInfo
  /** A fresh workspace that already holds the `sample_products` dataset. */
  loadedWorkspace: WorkspaceInfo
}

export const test = base.extend<Fixtures>({
  signedIn: [true, { option: true }],

  api: async ({ playwright }, use) => {
    const context = await playwright.request.newContext({
      baseURL: API_URL,
      extraHTTPHeaders: { Authorization: `Bearer ${ACCESS_TOKEN}` },
    })
    await use(new Api(context))
    await context.dispose()
  },

  context: async ({ context, signedIn }, use) => {
    // Pin the language and skip the onboarding tour, which otherwise opens on every new workspace.
    await context.addInitScript(() => {
      localStorage.setItem('locale', 'en')
      localStorage.setItem('tour', JSON.stringify({ status: 'dismissed', step: 0 }))
    })
    if (signedIn) {
      const hosts = new Set([new URL(BASE_URL).hostname, new URL(API_URL).hostname])
      await context.addCookies([...hosts].map((domain) => ({ name: 'access_token', value: ACCESS_TOKEN, domain, path: '/' })))
    }
    await use(context)
  },

  workspace: async ({ api }, use) => {
    const workspace = await api.createWorkspace(uniqueName('ws'))
    await use(workspace)
    await api.deleteWorkspace(workspace.id)
  },

  loadedWorkspace: async ({ api }, use) => {
    const workspace = await api.createWorkspace(uniqueName('loaded'))
    // Delete even when the import fails, so a broken run does not use up the plan's workspace limit.
    try {
      await api.importCsv(workspace.id, DATASET_KEY, SAMPLE_CSV)
      await use(workspace)
    } finally {
      await api.deleteWorkspace(workspace.id)
    }
  },
})

export { expect }

/** Open the editor for a workspace and wait until the canvas toolbar is ready. */
export async function openEditor(page: Page, workspaceId: string) {
  await page.goto(`/app/${workspaceId}`)
  await expect(page.locator('[data-tour="run-btn"]')).toBeVisible()
}

/** Show the Datasets list in the left sidebar (the rail button toggles, so only click when it is not showing). */
export async function openResources(page: Page) {
  const rail = page.locator('[data-tour="rail-resources"]')
  if ((await rail.getAttribute('aria-pressed')) !== 'true') await rail.click()
  await expect(page.locator('[data-tour="rs-import"], .rs-empty, .rs-item').first()).toBeVisible()
}

/** Open a tab of the bottom panel (the tab button toggles, so only click when it is not the active one). */
export async function openDock(page: Page, tab: 'errors' | 'run' | 'preview') {
  const button = page.locator(`[data-tour="dock-${tab}"]`)
  if (!(await button.evaluate((el) => el.classList.contains('on')))) await button.click()
  await expect(button).toHaveClass(/\bon\b/)
}

export function datasetItem(page: Page, key: string) {
  return page.locator(`[data-tour="resource-${key}"]`)
}

/**
 * Press Run and wait for the Run tab to open. Pressing Run while the editor is still validating is ignored by the
 * app, so the click is repeated until the run has actually started.
 */
export async function runPipeline(page: Page) {
  const tab = page.locator('[data-tour="dock-run"]')
  await expect(async () => {
    if (!(await tab.evaluate((el) => el.classList.contains('on')))) await page.locator('[data-tour="run-btn"]').click({ timeout: 2_000 })
    await expect(tab).toHaveClass(/\bon\b/, { timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
}
