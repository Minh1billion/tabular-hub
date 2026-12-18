import { request as playwrightRequest } from '@playwright/test'
import { test, expect } from '../support/fixtures'
import { API_URL, BASE_URL } from '../support/env'
import { signSessionToken } from '../support/jwt'

test.describe('Anonymous visitor', () => {
  test.use({ signedIn: false })

  test('E2E-01 is sent to the home page with a sign-in prompt when opening the workspaces page', async ({ page }) => {
    await page.goto('/app')

    await expect(page).toHaveURL(`${BASE_URL}/`)
    const dialog = page.getByRole('dialog', { name: 'Sign in to Tabular Hub' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', `${API_URL}/auth/google/login`)
    await expect(dialog.getByRole('link', { name: 'Continue with GitHub' })).toHaveAttribute('href', `${API_URL}/auth/github/login`)
  })

  test('E2E-02 cannot open an editor link without signing in', async ({ page }) => {
    await page.goto('/app/00000000-0000-0000-0000-000000000000')

    await expect(page).toHaveURL(`${BASE_URL}/`)
    await expect(page.getByRole('dialog', { name: 'Sign in to Tabular Hub' })).toBeVisible()
  })

  test('E2E-03 sees a call to action on the home page that opens the same prompt', async ({ page }) => {
    await page.goto('/')
    await page.locator('.hm-hero').getByRole('button').first().click()

    await expect(page.getByRole('dialog', { name: 'Sign in to Tabular Hub' })).toBeVisible()
  })

  test('E2E-04 is rejected by the API', async ({ playwright }) => {
    const anonymous = await playwright.request.newContext({ baseURL: API_URL })
    for (const path of ['/auth/me', '/workspaces']) {
      expect((await anonymous.get(path)).status(), path).toBe(401)
    }
    await anonymous.dispose()
  })
})

test.describe('Signed-in user', () => {
  test('E2E-05 lands on the workspaces page and sees their account', async ({ page }) => {
    await page.goto('/app')

    await expect(page.getByRole('heading', { name: 'Your workspaces' })).toBeVisible()
    await page.getByRole('button', { name: 'Account' }).click()
    await expect(page.getByRole('menu')).toContainText('e2e@tabular-hub.local')
  })

  test('E2E-06 is taken straight to their workspaces from the home page', async ({ page }) => {
    await page.goto('/')

    await page.getByRole('link', { name: 'Open workspaces' }).first().click()
    await expect(page).toHaveURL(/\/app$/)
  })

  test('E2E-07 can log out, after which the session no longer works', async ({ browser, api }) => {
    const secret = process.env.E2E_JWT_SECRET
    test.skip(!secret, 'Set E2E_JWT_SECRET to the API JWT_SECRET so this test can use its own, disposable session')

    const me = await (await api.request.get('/auth/me')).json()
    const token = signSessionToken(me.id, secret!)
    const context = await browser.newContext()
    await context.addInitScript(() => localStorage.setItem('locale', 'en'))
    const hosts = new Set([new URL(BASE_URL).hostname, new URL(API_URL).hostname])
    await context.addCookies([...hosts].map((domain) => ({ name: 'access_token', value: token, domain, path: '/' })))
    const own = await context.newPage()

    await own.goto(`${BASE_URL}/app`)
    await own.getByRole('button', { name: 'Account' }).click()
    await own.getByRole('menuitem', { name: 'Log out' }).click()
    await expect(own.getByRole('dialog')).toContainText('Are you sure you want to log out')
    await own.getByRole('dialog').getByRole('button', { name: 'Log out' }).click()

    await expect(own).toHaveURL(`${BASE_URL}/`)
    await own.goto(`${BASE_URL}/app`)
    await expect(own).toHaveURL(`${BASE_URL}/`)

    // The token itself is revoked, not just the cookie removed from this browser.
    const replay = await playwrightRequest.newContext({ baseURL: API_URL, extraHTTPHeaders: { Authorization: `Bearer ${token}` } })
    expect((await replay.get('/auth/me')).status()).toBe(401)
    await replay.dispose()
    await context.close()
  })
})
