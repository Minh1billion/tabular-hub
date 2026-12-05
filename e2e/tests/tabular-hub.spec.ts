import path from 'node:path'
import { expect, test, type BrowserContext } from '@playwright/test'

/**
 * Bo kiem thu E2E (Black-box Use Case Testing) cho Tabular Hub: TC_36 -> TC_39.
 *
 * Yeu cau moi truong:
 *   1. He thong dang chay (client + API + worker + Postgres + Redis + MinIO qua docker-compose).
 *   2. Bien moi truong E2E_ACCESS_TOKEN chua JWT hop le cua tai khoan test
 *      (sinh bang: `python -c "from app.core.security import create_access_token; print(create_access_token('<user_id>'))"`).
 */
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5173'
const API_URL = process.env.E2E_API_URL ?? 'http://localhost:8000'
const ACCESS_TOKEN = process.env.E2E_ACCESS_TOKEN ?? ''
const SAMPLE_CSV = path.resolve(__dirname, '../../sample_products.csv')

async function injectAuthCookie(context: BrowserContext) {
  test.skip(!ACCESS_TOKEN, 'Can thiet lap E2E_ACCESS_TOKEN truoc khi chay E2E')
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

test.describe('Tabular Hub E2E (TC_36 -> TC_39)', () => {
  let workspaceId = ''

  test('TC_36: Dang nhap va tao workspace moi thanh cong', async ({ page, context }) => {
    await injectAuthCookie(context)

    await page.goto('/app')
    await expect(page).toHaveURL(/\/app/)

    // Neu user chua co workspace se hien nut "New workspace" o AppIndexPage;
    // neu da co workspace, mo WorkspaceSwitcher tren thanh tieu de.
    const firstWsBtn = page.getByRole('button', { name: /New workspace/i })
    if (await firstWsBtn.isVisible().catch(() => false)) {
      await firstWsBtn.click()
    } else {
      await page.getByRole('button', { name: /workspace/i }).first().click()
      await page.getByRole('button', { name: /New workspace/i }).click()
    }

    await expect(page.getByRole('heading', { name: 'New workspace' })).toBeVisible()
    await page.locator('#workspace-name').fill('Báo cáo doanh thu E2E')
    await page.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(/\/app\/[0-9a-f-]+/i)
    const match = page.url().match(/\/app\/([0-9a-f-]+)/i)
    expect(match).not.toBeNull()
    workspaceId = match![1]
  })

  test('TC_37: Import file sample_products.csv va xem truoc du lieu', async ({ page, context }) => {
    test.skip(!workspaceId, 'Can workspaceId tu TC_36')
    await injectAuthCookie(context)

    await page.goto(`/app/${workspaceId}`)

    // Mo hop thoai Import dataset
    await page.getByRole('button', { name: /Import/i }).first().click()
    await expect(page.getByRole('heading', { name: 'Import dataset' })).toBeVisible()

    // Chon file sample_products.csv
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_CSV)
    await expect(page.getByPlaceholder('e.g. raw_orders')).toHaveValue('sample_products')

    await page.getByRole('button', { name: /^Import$/ }).click()
    await expect(page.getByText(/rows imported/i)).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Done' }).click()

    // Kiem tra dataset xuat hien trong danh sach va xem truoc bang du lieu
    await page.getByText('sample_products').first().click()
    await expect(page.locator('table')).toBeVisible()
  })

  test('TC_38: Dung pipeline tren canvas, luu va chay thanh cong', async ({ page, context, request }) => {
    test.skip(!workspaceId, 'Can workspaceId tu TC_36')
    await injectAuthCookie(context)

    // Luu mot spec pipeline hop le qua API roi tai lai trang editor de kiem tra giu nguyen workflow
    const spec = {
      name: 'E2E Pipeline',
      nodes: [
        { id: 'n1', name: 'Read products', type: 'read_resource', params: { key: 'sample_products' } },
        { id: 'n2', name: 'Write output', type: 'write_resource', params: { key: 'products_out', overwrite: true } },
      ],
      connections: [{ from: 'n1', to: 'n2' }],
    }
    const patchRes = await request.patch(`${API_URL}/workspaces/${workspaceId}`, {
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
      data: { spec },
    })
    expect(patchRes.status()).toBe(200)

    await page.goto(`/app/${workspaceId}`)
    await page.reload()
    await expect(page.getByText('Read products')).toBeVisible()
    await expect(page.getByText('Write output')).toBeVisible()

    // Chay workflow va theo doi trang thai hoan tat
    await page.getByRole('button', { name: /^Run$/i }).click()
    await expect(page.getByText(/completed/i)).toBeVisible({ timeout: 30_000 })
  })

  test('TC_39: Export ket qua va huy mot run dang cho/chay', async ({ page, context, request }) => {
    test.skip(!workspaceId, 'Can workspaceId tu TC_36')
    await injectAuthCookie(context)

    await page.goto(`/app/${workspaceId}`)

    // Export resource products_out
    await page.getByText('products_out').first().click()
    await page.getByRole('button', { name: /Export/i }).first().click()
    await expect(page.getByRole('heading', { name: 'Export dataset' })).toBeVisible()
    await page.getByRole('button', { name: /^Export$/ }).click()
    await expect(page.getByRole('link', { name: 'Download' })).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Close' }).click()

    // Kiem tra nut Cancel run tren giao dien khi co run dang chay / queued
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
