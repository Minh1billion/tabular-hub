import type { Page } from '@playwright/test'
import { test, expect, openEditor } from '../support/fixtures'
import { uniqueName } from '../support/api'

function card(page: Page, name: string) {
  return page.locator('.ws-card', { has: page.getByRole('heading', { name, exact: true }) })
}

async function openCardMenu(page: Page, name: string) {
  await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
}

test.describe('Workspaces page', () => {
  test('E2E-08 creates a workspace and opens it in the editor', async ({ page, api }) => {
    const name = uniqueName('created')
    await page.goto('/app')

    await page.getByRole('button', { name: 'Create workspace' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'New workspace' })
    await dialog.locator('#workspace-name').fill(name)
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(/\/app\/[0-9a-f-]{36}$/)
    await expect(page.locator('[data-tour="run-btn"]')).toBeVisible()
    await expect(page.locator('.ws-trigger')).toContainText(name)

    const id = page.url().split('/').pop()!
    const saved = (await api.listWorkspaces()).find((w) => w.id === id)
    expect(saved?.name).toBe(name)
    await api.deleteWorkspace(id)
  })

  test('E2E-09 does not allow creating a workspace without a name', async ({ page }) => {
    await page.goto('/app')
    await page.getByRole('button', { name: 'Create workspace' }).first().click()

    const dialog = page.getByRole('dialog', { name: 'New workspace' })
    await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled()
    await dialog.locator('#workspace-name').fill('   ')
    await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled()

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\/app$/)
  })

  test('E2E-10 lists a new workspace with its status and opens it from the card', async ({ page, workspace }) => {
    await page.goto('/app')

    const item = card(page, workspace.name)
    await expect(item).toBeVisible()
    await expect(item).toContainText('Owner')
    await expect(item).toContainText('No runs yet')
    await expect(item).toContainText(/0 datasets?/)

    await item.click()
    await expect(page).toHaveURL(new RegExp(`/app/${workspace.id}$`))
    await expect(page.locator('[data-tour="run-btn"]')).toBeVisible()
  })

  test('E2E-11 filters workspaces by name', async ({ page, api, workspace }) => {
    const other = await api.createWorkspace(uniqueName('other'))
    try {
      await page.goto('/app')
      await expect(card(page, workspace.name)).toBeVisible()
      await expect(card(page, other.name)).toBeVisible()

      const search = page.getByRole('textbox', { name: 'Search workspaces' })
      await search.fill(workspace.name)
      await expect(card(page, workspace.name)).toBeVisible()
      await expect(card(page, other.name)).toHaveCount(0)

      await search.fill('no-workspace-has-this-name')
      await expect(page.getByRole('heading', { name: 'No matching workspaces' })).toBeVisible()

      await page.getByRole('button', { name: 'Clear filters' }).click()
      await expect(card(page, workspace.name)).toBeVisible()
      await expect(card(page, other.name)).toBeVisible()
    } finally {
      await api.deleteWorkspace(other.id)
    }
  })

  test('E2E-12 renames a workspace from its card menu', async ({ page, api, workspace }) => {
    const renamed = uniqueName('renamed')
    await page.goto('/app')

    await openCardMenu(page, workspace.name)
    await page.getByRole('button', { name: 'Rename' }).click()
    const dialog = page.getByRole('dialog', { name: 'Rename workspace' })
    await expect(dialog.locator('#workspace-name')).toHaveValue(workspace.name)
    await dialog.locator('#workspace-name').fill(renamed)
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect(card(page, renamed)).toBeVisible()
    await expect(card(page, workspace.name)).toHaveCount(0)
    expect((await api.listWorkspaces()).find((w) => w.id === workspace.id)?.name).toBe(renamed)
  })

  test('E2E-13 deletes a workspace only after confirmation', async ({ page, api }) => {
    const doomed = await api.createWorkspace(uniqueName('doomed'))
    try {
      await page.goto('/app')

      await openCardMenu(page, doomed.name)
      await page.getByRole('button', { name: 'Delete' }).click()
      const confirm = page.getByRole('dialog').filter({ hasText: `Delete "${doomed.name}"?` })
      await expect(confirm).toContainText('cannot be undone')
      await confirm.getByRole('button', { name: 'Cancel' }).click()
      await expect(card(page, doomed.name)).toBeVisible()

      await openCardMenu(page, doomed.name)
      await page.getByRole('button', { name: 'Delete' }).click()
      await confirm.getByRole('button', { name: 'Delete workspace' }).click()

      await expect(card(page, doomed.name)).toHaveCount(0)
      expect((await api.listWorkspaces()).some((w) => w.id === doomed.id)).toBe(false)
    } finally {
      await api.deleteWorkspace(doomed.id)
    }
  })

  test('E2E-14 shows a clear message for a workspace that does not exist', async ({ page }) => {
    await page.goto('/app/00000000-0000-4000-8000-000000000000')

    await expect(page.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
    await page.getByRole('link', { name: 'Open another workspace' }).click()
    await expect(page).toHaveURL(/\/app$/)
  })
})

test.describe('Workspace switcher', () => {
  test('E2E-15 switches to another workspace', async ({ page, api, workspace }) => {
    const other = await api.createWorkspace(uniqueName('second'))
    try {
      await openEditor(page, workspace.id)
      await expect(page.locator('.ws-trigger')).toContainText(workspace.name)

      await page.locator('.ws-trigger').click()
      await page.getByRole('option', { name: other.name }).click()

      await expect(page).toHaveURL(new RegExp(`/app/${other.id}$`))
      await expect(page.locator('.ws-trigger')).toContainText(other.name)
    } finally {
      await api.deleteWorkspace(other.id)
    }
  })

  test('E2E-16 creates a workspace from the switcher', async ({ page, api, workspace }) => {
    const name = uniqueName('from-switcher')
    await openEditor(page, workspace.id)

    await page.locator('.ws-trigger').click()
    await page.locator('.ws-actions').getByRole('button', { name: 'New workspace' }).click()
    const dialog = page.getByRole('dialog', { name: 'New workspace' })
    await dialog.locator('#workspace-name').fill(name)
    await dialog.getByRole('button', { name: 'Create' }).click()

    await expect(page).toHaveURL(/\/app\/[0-9a-f-]{36}$/)
    await expect(page).not.toHaveURL(new RegExp(workspace.id))
    await expect(page.locator('.ws-trigger')).toContainText(name)
    await api.deleteWorkspace(page.url().split('/').pop()!)
  })

  test('E2E-17 deletes the current workspace and returns to the list', async ({ page, api }) => {
    const doomed = await api.createWorkspace(uniqueName('delete-current'))
    try {
      await openEditor(page, doomed.id)

      await page.locator('.ws-trigger').click()
      await page.locator('.ws-actions').getByRole('button', { name: 'Delete current' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Delete workspace' }).click()

      await expect(page).toHaveURL(/\/app$/)
      expect((await api.listWorkspaces()).some((w) => w.id === doomed.id)).toBe(false)
    } finally {
      await api.deleteWorkspace(doomed.id)
    }
  })
})
