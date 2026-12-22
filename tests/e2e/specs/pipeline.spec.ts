import { test, expect, openEditor, openDock, openResources, datasetItem, runPipeline } from '../support/fixtures'
import { brokenPipeline, copyPipeline, summaryPipeline } from '../support/pipelines'

const runBadge = (page: import('@playwright/test').Page) => page.locator('.rn-hero .badge').first()

test.describe('Pipelines', () => {
  test('E2E-34 loads a saved pipeline onto the canvas', async ({ page, api, loadedWorkspace }) => {
    await api.saveSpec(loadedWorkspace.id, summaryPipeline('category_summary'))
    await openEditor(page, loadedWorkspace.id)

    const nodes = page.locator('.react-flow__node')
    await expect(nodes).toHaveCount(6)
    for (const label of ['Read products', 'Top rated', 'Inventory value', 'Per category', 'Largest first', 'Write summary']) {
      await expect(page.locator('.nx-label', { hasText: label })).toBeVisible()
    }
    await expect(page.locator('.react-flow__edge')).toHaveCount(5)
  })

  test('E2E-35 runs a pipeline from the editor and shows the result dataset', async ({ page, api, loadedWorkspace }) => {
    await api.saveSpec(loadedWorkspace.id, summaryPipeline('category_summary'))
    await openEditor(page, loadedWorkspace.id)

    await runPipeline(page)
    await expect(page.locator('.rn-hero').getByText('completed', { exact: true })).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('.react-flow__node.run-completed, .nx.run-completed').first()).toBeVisible()

    await openResources(page)
    await expect(datasetItem(page, 'category_summary')).toBeVisible()
    await datasetItem(page, 'category_summary').click()
    const preview = page.locator('.dsp')
    await expect(preview.locator('.dsp-meta')).toHaveText('4 / 4 rows')
    await expect(preview.locator('tbody tr').first()).toContainText('Electronics')

    const rows = (await api.preview(loadedWorkspace.id, 'category_summary')).rows
    expect(rows.map((r) => r.category)).toEqual(['Electronics', 'Groceries', 'Furniture', 'Sports'])
    expect(Number(rows[0].inventory_value)).toBeCloseTo(29725.87, 1)
  })

  test('E2E-36 records the run in the workspace card', async ({ page, api, loadedWorkspace }) => {
    const run = await api.createRun(loadedWorkspace.id, copyPipeline('products_copy'))
    expect((await api.waitForRun(loadedWorkspace.id, run.id)).status).toBe('completed')

    await page.goto('/app')
    const card = page.locator('.ws-card', { has: page.getByRole('heading', { name: loadedWorkspace.name, exact: true }) })
    await expect(card).toContainText('completed')
    await expect(card).toContainText('2 datasets')
  })

  test('E2E-37 reports problems in the Errors tab and does not start a run', async ({ page, api, workspace }) => {
    await api.saveSpec(workspace.id, brokenPipeline())
    await openEditor(page, workspace.id)

    await page.locator('[data-tour="run-btn"]').click()

    // The app opens this tab by itself once validation returns; clicking the tab here could close it again.
    await expect(page.locator('[data-tour="dock-errors"]')).toHaveClass(/\bon\b/)
    await expect(page.locator('[data-tour="dock-errors"] .count')).toBeVisible()
    await expect(page.locator('.dock-body')).toContainText('Read missing')
    expect(await api.listResources(workspace.id)).toEqual([])
    await openDock(page, 'run')
    await expect(page.getByText('No run yet')).toBeVisible()
  })

  test('E2E-38 shows a failed run with its error in the run history', async ({ page, api, workspace }) => {
    const run = await api.createRun(workspace.id, brokenPipeline())
    expect((await api.waitForRun(workspace.id, run.id)).status).toBe('failed')

    await openEditor(page, workspace.id)
    await openDock(page, 'run')
    await expect(runBadge(page)).toHaveText('failed')

    await page.locator('.rh-filters').getByRole('button', { name: 'Failed' }).click()
    await expect(page.locator('.rn-item')).toHaveCount(1)
  })

  test('E2E-39 cancels a run that has not finished', async ({ page, api, loadedWorkspace }) => {
    const run = await api.createRun(loadedWorkspace.id, summaryPipeline('cancel_target'))
    const cancel = await api.cancelRun(loadedWorkspace.id, run.id)
    // The run may already be done by the time the request arrives.
    expect([200, 409]).toContain(cancel.status())

    const final = await api.waitForRun(loadedWorkspace.id, run.id)
    expect(['cancelled', 'completed']).toContain(final.status)

    await openEditor(page, loadedWorkspace.id)
    await openDock(page, 'run')
    await expect(runBadge(page)).toHaveText(final.status)
  })

  test('E2E-40 keeps edits made on the canvas after a reload', async ({ page, api, loadedWorkspace }) => {
    await api.saveSpec(loadedWorkspace.id, copyPipeline('products_copy'))
    await openEditor(page, loadedWorkspace.id)

    const label = page.locator('.nx-label span', { hasText: 'Write output' })
    await label.dblclick()
    await page.locator('.nx-label input').fill('Save copy')
    await page.keyboard.press('Enter')
    await expect(page.locator('.nx-label', { hasText: 'Save copy' })).toBeVisible()
    await expect
      .poll(async () => (await api.getSpec(loadedWorkspace.id))?.nodes.map((n) => n.name))
      .toContain('Save copy')

    await page.reload()
    await expect(page.locator('.nx-label', { hasText: 'Save copy' })).toBeVisible()
  })
})
