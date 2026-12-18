import fs from 'node:fs'
import { test, expect, openEditor } from '../support/fixtures'
import { copyPipeline } from '../support/pipelines'

test.describe('Pipeline editor', () => {
  test('E2E-28 adds a node by dragging it from the palette and saves it automatically', async ({ page, api, workspace }) => {
    await openEditor(page, workspace.id)
    await expect(page.locator('.react-flow__node')).toHaveCount(0)

    // The Transform list is long, so bring the node into view before grabbing it.
    await page.locator('[data-tour="node-filter"]').scrollIntoViewIfNeeded()
    const source = (await page.locator('[data-tour="node-filter"]').boundingBox())!
    const canvas = (await page.locator('.ed-canvas').boundingBox())!
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
    await page.mouse.down()
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 3, { steps: 12 })
    await page.mouse.up()

    await expect(page.locator('.react-flow__node')).toHaveCount(1)
    await expect(page.locator('[data-tour="canvas-node-filter"]')).toBeVisible()
    await expect
      .poll(async () => (await api.getSpec(workspace.id))?.nodes.map((n) => n.type))
      .toEqual(['filter'])
  })

  test('E2E-29 removes the selected node with the Delete key', async ({ page, api, loadedWorkspace }) => {
    await api.saveSpec(loadedWorkspace.id, copyPipeline('products_copy'))
    await openEditor(page, loadedWorkspace.id)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    await page.locator('.react-flow__node', { hasText: 'Write output' }).click()
    await page.keyboard.press('Delete')

    await expect(page.locator('.react-flow__node')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge')).toHaveCount(0)
    await expect.poll(async () => (await api.getSpec(loadedWorkspace.id))?.nodes.length).toBe(1)
  })

  test('E2E-30 downloads the pipeline as JSON', async ({ page, api, loadedWorkspace }) => {
    await api.saveSpec(loadedWorkspace.id, copyPipeline('products_copy', 'My Pipeline'))
    await openEditor(page, loadedWorkspace.id)
    await expect(page.locator('.react-flow__node')).toHaveCount(2)

    await page.getByRole('button', { name: 'Advance' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Download .json' }).click()
    const file = await download

    expect(file.suggestedFilename()).toBe('My_Pipeline.json')
    const spec = JSON.parse(fs.readFileSync((await file.path())!, 'utf8'))
    expect(spec.nodes.map((n: { type: string }) => n.type)).toEqual(['fetch_internal', 'push_internal'])
    expect(spec.connections).toEqual([{ from: 'n1', to: 'n2' }])
  })

  test('E2E-31 replaces the pipeline by importing a JSON file', async ({ page, api, workspace }) => {
    await openEditor(page, workspace.id)
    await expect(page.locator('.react-flow__node')).toHaveCount(0)

    await page.getByRole('button', { name: 'Advance' }).click()
    await page.getByRole('menuitem', { name: 'Import JSON' }).click()
    await page.locator('input[type="file"][accept*="json"]').setInputFiles({
      name: 'pipeline.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(copyPipeline('imported_copy', 'Imported'))),
    })

    await expect(page.locator('.react-flow__node')).toHaveCount(2)
    await expect(page.locator('.nx-label', { hasText: 'Read products' })).toBeVisible()
    await expect.poll(async () => (await api.getSpec(workspace.id))?.nodes.length).toBe(2)
  })

  test('E2E-32 rejects a JSON file that is not a pipeline', async ({ page, workspace }) => {
    await openEditor(page, workspace.id)

    await page.getByRole('button', { name: 'Advance' }).click()
    await page.getByRole('menuitem', { name: 'Import JSON' }).click()
    await page.locator('input[type="file"][accept*="json"]').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('this is not json'),
    })

    await expect(page.locator('.save-state')).not.toHaveText('Saved')
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
  })

  test('E2E-33 opens the node settings by double-clicking a node', async ({ page, api, loadedWorkspace }) => {
    await api.saveSpec(loadedWorkspace.id, copyPipeline('products_copy'))
    await openEditor(page, loadedWorkspace.id)

    await page.locator('.react-flow__node', { hasText: 'Read products' }).dblclick()

    await expect(page.locator('.react-flow__node.selected, .nx.selected').first()).toBeVisible()
    await expect(page.getByText('sample_products').first()).toBeVisible()
  })
})
