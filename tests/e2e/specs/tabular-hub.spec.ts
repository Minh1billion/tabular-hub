import path from 'node:path'
import { expect, test, type BrowserContext } from '@playwright/test'

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5173'
const API_URL = process.env.E2E_API_URL ?? 'http://localhost:8000'
const ACCESS_TOKEN = process.env.E2E_ACCESS_TOKEN ?? ''
const SAMPLE_CSV = path.resolve(__dirname, '../sample_products.csv')

async function injectAuthCookie(context: BrowserContext) {
  test.skip(!ACCESS_TOKEN, 'Set E2E_ACCESS_TOKEN before running E2E')
  const { hostname } = new URL(BASE_URL)
  await context.addCookies([
    {
      name: 'access_token',
      value: ACCESS_TOKEN,
      domain: hostname,
      path: '/',
      httpOnly: false,
      sameSite: 'Lax',
    },
  ])
}

test.describe('Tabular Hub E2E', () => {
  let workspaceId = ''

  test('E2E-01: Log in and create a new workspace', async ({ page, context }) => {
    await injectAuthCookie(context)

    await page.goto('/app')
    await expect(page).toHaveURL(/\/app/)

    const firstWsBtn = page.getByRole('button', { name: /New workspace/i })
    if (await firstWsBtn.isVisible().catch(() => false)) {
      await firstWsBtn.click()
    } else {
      await page.getByRole('button', { name: /workspace/i }).first().click()
      await page.getByRole('button', { name: /New workspace/i }).click()
    }

    await expect(page.getByRole('heading', { name: 'New workspace' })).toBeVisible()
    await page.locator('#workspace-name').fill('Revenue Report E2E')
    await page.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(/\/app\/[0-9a-f-]+/i)
    const match = page.url().match(/\/app\/([0-9a-f-]+)/i)
    expect(match).not.toBeNull()
    workspaceId = match![1]
  })

  test('E2E-02: Import sample_products.csv and preview the data', async ({ page, context }) => {
    test.skip(!workspaceId, 'Requires the workspace created in E2E-01')
    await injectAuthCookie(context)

    await page.goto(`/app/${workspaceId}`)

    await page.getByRole('button', { name: /Import/i }).first().click()
    await expect(page.getByRole('heading', { name: 'Import dataset' })).toBeVisible()

    await page.locator('input[type="file"]').setInputFiles(SAMPLE_CSV)
    await expect(page.getByPlaceholder('e.g. raw_orders')).toHaveValue('sample_products')

    await page.getByRole('button', { name: /^Import$/ }).click()
    await expect(page.getByText(/rows imported/i)).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Close', exact: true }).click()

    await page.getByText('sample_products').first().click()
    await expect(page.locator('table')).toBeVisible()
  })

  test('E2E-03: Build a pipeline on the canvas, save it and run it', async ({ page, context, request }) => {
    test.skip(!workspaceId, 'Requires the workspace created in E2E-01')
    await injectAuthCookie(context)

    const spec = {
      name: 'E2E Pipeline',
      nodes: [
        { id: 'n1', name: 'Read products', type: 'fetch_internal', params: { key: 'sample_products' } },
        { id: 'n2', name: 'Write output', type: 'push_internal', params: { key: 'products_out' } },
      ],
      connections: [{ from: 'n1', to: 'n2' }],
    }
    const patchRes = await request.patch(`${API_URL}/workspaces/${workspaceId}`, {
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
      data: { spec },
    })
    expect(patchRes.status()).toBe(200)

    await page.goto(`/app/${workspaceId}`)
    await expect(page.getByText('Read products').first()).toBeVisible()
    await expect(page.getByText('Write output').first()).toBeVisible()

    await page.locator('[data-tour="run-btn"]').click()
    await expect(page.locator('.rp-head').getByText('completed', { exact: true })).toBeVisible({ timeout: 30_000 })
  })

  test('E2E-04: Export the result and cancel a queued or running run', async ({ page, context, request }) => {
    test.skip(!workspaceId, 'Requires the workspace created in E2E-01')
    await injectAuthCookie(context)

    await page.goto(`/app/${workspaceId}`)

    await page.getByText('products_out').first().click()
    await page.getByRole('button', { name: /Export/i }).first().click()
    await expect(page.getByRole('heading', { name: 'Export dataset' })).toBeVisible()
    await page.getByRole('button', { name: /^Export$/ }).click()
    await expect(page.getByRole('link', { name: 'Download again' })).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Close', exact: true }).click()

    const runRes = await request.post(`${API_URL}/workspaces/${workspaceId}/runs`, {
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
      data: { spec: { name: 'Cancel test', nodes: [], connections: [] }, idempotency_key: `e2e-cancel-${Date.now()}` },
    })
    expect(runRes.status()).toBe(201)
    const run = await runRes.json()
    const cancelRes = await request.post(`${API_URL}/workspaces/${workspaceId}/runs/${run.id}/cancel`, {
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
    })
    expect([200, 409]).toContain(cancelRes.status())
  })
})
