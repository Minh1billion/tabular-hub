import { expect, test } from '@playwright/test'

const API_URL = process.env.E2E_API_URL ?? 'http://localhost:8000'
const LOCAL_MODE = process.env.E2E_AUTH_DISABLED === '1'

test.describe('Tabular Hub local mode', () => {
  test.skip(!LOCAL_MODE, 'Set E2E_AUTH_DISABLED=1 against a stack started with AUTH_ENABLED=false')

  test('E2E-05: features endpoint reports sign-in disabled', async ({ request }) => {
    const res = await request.get(`${API_URL}/features`)
    expect(res.status()).toBe(200)
    expect((await res.json()).auth_enabled).toBe(false)
  })

  test('E2E-06: create a workspace without any credentials', async ({ page, request }) => {
    const created = await request.post(`${API_URL}/workspaces`, { data: { name: 'Local Mode E2E' } })
    expect(created.status()).toBe(201)
    const workspace = await created.json()

    await page.goto(`/app/${workspace.id}`)
    await expect(page).toHaveURL(new RegExp(`/app/${workspace.id}`))
    await expect(page.locator('[data-tour="run-btn"]')).toBeVisible()
    await expect(page.getByRole('button', { name: /Share/i })).toHaveCount(0)
  })
})
