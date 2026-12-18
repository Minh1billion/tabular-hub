import fs from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect, openEditor, openResources, datasetItem } from '../support/fixtures'
import { DATASET_KEY, SAMPLE_COLUMNS, SAMPLE_CSV, SAMPLE_ROWS } from '../support/constants'

async function openImportDialog(page: Page) {
  await openResources(page)
  await page.locator('[data-tour="rs-import"]').click()
  const dialog = page.getByRole('dialog', { name: 'Import dataset' })
  await expect(dialog).toBeVisible()
  return dialog
}

function csvWithRows(count: number) {
  const lines = ['id,label,score', ...Array.from({ length: count }, (_, i) => `${i + 1},item_${i + 1},${(i * 7) % 100}`)]
  return Buffer.from(`${lines.join('\n')}\n`)
}

test.describe('Importing a dataset', () => {
  test('E2E-18 imports a CSV file and previews its rows', async ({ page, api, workspace }) => {
    await openEditor(page, workspace.id)
    await openResources(page)
    await expect(page.locator('.rs-empty')).toContainText('No datasets yet')

    const dialog = await openImportDialog(page)
    await dialog.locator('input[type="file"]').setInputFiles(SAMPLE_CSV)
    await expect(dialog.getByPlaceholder('e.g. raw_orders')).toHaveValue(DATASET_KEY)
    await dialog.getByRole('button', { name: 'Import', exact: true }).click()

    await expect(dialog).toContainText(`${SAMPLE_ROWS} rows imported`)
    await expect(dialog).toBeHidden()
    await expect(datasetItem(page, DATASET_KEY)).toBeVisible()

    await datasetItem(page, DATASET_KEY).click()
    const preview = page.locator('.dsp')
    await expect(preview.locator('.dsp-title h2')).toHaveText(DATASET_KEY)
    await expect(preview.locator('.dsp-meta')).toHaveText(`${SAMPLE_ROWS} / ${SAMPLE_ROWS} rows`)
    await expect(preview.locator('thead th:not(.dt-idx)')).toHaveText(SAMPLE_COLUMNS)
    await expect(preview.locator('tbody tr')).toHaveCount(SAMPLE_ROWS)
    await expect(preview.locator('tbody tr').first()).toContainText('MacBook Air')

    expect(await api.listResources(workspace.id)).toEqual([DATASET_KEY])
  })

  test('E2E-19 lets the user choose a different name for the dataset', async ({ page, api, workspace }) => {
    await openEditor(page, workspace.id)

    const dialog = await openImportDialog(page)
    await dialog.locator('input[type="file"]').setInputFiles(SAMPLE_CSV)
    await dialog.getByPlaceholder('e.g. raw_orders').fill('raw_products')
    await dialog.getByRole('button', { name: 'Import', exact: true }).click()

    await expect(dialog).toContainText(`${SAMPLE_ROWS} rows imported`)
    await expect(datasetItem(page, 'raw_products')).toBeVisible()
    expect(await api.listResources(workspace.id)).toEqual(['raw_products'])
  })

  test('E2E-20 refuses to replace an existing dataset unless overwrite is on', async ({ page, api, loadedWorkspace }) => {
    await openEditor(page, loadedWorkspace.id)
    const dialog = await openImportDialog(page)
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'sample_products.csv', mimeType: 'text/csv', buffer: csvWithRows(3) })

    const importButton = dialog.getByRole('button', { name: 'Import', exact: true })
    await expect(dialog).toContainText('already exists')
    await expect(importButton).toBeDisabled()

    await dialog.locator('label.check').click()
    await expect(dialog.getByLabel('Overwrite if exists')).toBeChecked()
    await expect(dialog).toContainText('will be permanently overwritten')
    await expect(importButton).toBeEnabled()
    await importButton.click()

    await expect(dialog).toContainText('3 rows imported')
    expect((await api.preview(loadedWorkspace.id, DATASET_KEY)).row_count).toBe(3)
  })

  test('E2E-21 rejects files that cannot be imported', async ({ page, api, workspace }) => {
    await openEditor(page, workspace.id)
    const dialog = await openImportDialog(page)
    const input = dialog.locator('input[type="file"]')
    const importButton = dialog.getByRole('button', { name: 'Import', exact: true })

    await input.setInputFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.alloc(0) })
    await expect(dialog).toContainText('is empty (0 B)')
    await expect(importButton).toBeDisabled()

    await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('just some notes') })
    await expect(dialog).toContainText('Unsupported file format (.txt)')
    await expect(importButton).toBeDisabled()

    await input.setInputFiles({ name: 'blank.csv', mimeType: 'text/csv', buffer: Buffer.from('   \n  \n') })
    await expect(dialog).toContainText('only whitespace')

    await input.setInputFiles({ name: 'fake.parquet', mimeType: 'application/octet-stream', buffer: Buffer.from('this is not parquet') })
    await expect(dialog).toContainText('does not match Apache Parquet')

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(await api.listResources(workspace.id)).toEqual([])
  })

  test('E2E-22 can be cancelled without importing anything', async ({ page, api, workspace }) => {
    await openEditor(page, workspace.id)
    const dialog = await openImportDialog(page)
    await dialog.locator('input[type="file"]').setInputFiles(SAMPLE_CSV)

    await dialog.getByRole('button', { name: 'Cancel' }).click()

    await expect(dialog).toBeHidden()
    await expect(page.locator('.rs-empty')).toBeVisible()
    expect(await api.listResources(workspace.id)).toEqual([])
  })
})

test.describe('Working with a dataset', () => {
  test('E2E-23 pages through a larger dataset', async ({ page, api, workspace }) => {
    await api.importCsv(workspace.id, 'big_table', csvWithRows(45))
    await openEditor(page, workspace.id)
    await openResources(page)
    await datasetItem(page, 'big_table').click()

    const preview = page.locator('.dsp')
    await expect(preview.locator('.dsp-meta')).toHaveText('20 / 45 rows')
    await expect(preview.locator('tbody tr')).toHaveCount(20)
    await expect(preview.locator('.page-jump')).toContainText('of 3')
    await expect(preview.getByRole('button', { name: 'Previous' })).toBeDisabled()

    await preview.getByRole('button', { name: 'Next' }).click()
    await expect(preview.locator('tbody tr').first().locator('.dt-idx')).toHaveText('21')
    await expect(preview.locator('tbody tr').first()).toContainText('item_21')

    await preview.getByRole('button', { name: 'Next' }).click()
    await expect(preview.locator('.dsp-meta')).toHaveText('5 / 45 rows')
    await expect(preview.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  test('E2E-24 closes the preview', async ({ page, loadedWorkspace }) => {
    await openEditor(page, loadedWorkspace.id)
    await openResources(page)
    await datasetItem(page, DATASET_KEY).click()
    await expect(page.locator('.dsp')).toBeVisible()

    await page.locator('[data-tour="dsp-close"]').click()

    await expect(page.getByText('No dataset selected')).toBeVisible()
  })

  for (const format of ['csv', 'parquet'] as const) {
    test(`E2E-${format === 'csv' ? '25' : '26'} exports a dataset as ${format}`, async ({ page, loadedWorkspace }) => {
      await openEditor(page, loadedWorkspace.id)
      await openResources(page)
      await datasetItem(page, DATASET_KEY).hover()
      await datasetItem(page, DATASET_KEY).locator('[data-tour="resource-export"]').click()

      const dialog = page.getByRole('dialog', { name: 'Export dataset' })
      await expect(dialog).toContainText(DATASET_KEY)
      await dialog.getByRole('tab', { name: format, exact: true }).click()

      const download = page.waitForEvent('download')
      await dialog.getByRole('button', { name: 'Export', exact: true }).click()
      const file = await download

      expect(file.suggestedFilename()).toBe(`${DATASET_KEY}.${format}`)
      const content = fs.readFileSync((await file.path())!)
      if (format === 'csv') {
        const lines = content.toString('utf8').trim().split(/\r?\n/)
        expect(lines[0]).toBe(SAMPLE_COLUMNS.join(','))
        expect(lines).toHaveLength(SAMPLE_ROWS + 1)
        expect(content.toString('utf8')).toContain('MacBook Air')
      } else {
        expect(content.subarray(0, 4).toString('latin1')).toBe('PAR1')
      }
      await expect(dialog.getByRole('link', { name: 'Download again' })).toBeVisible()
    })
  }

  test('E2E-27 deletes a dataset after confirmation', async ({ page, api, loadedWorkspace }) => {
    await openEditor(page, loadedWorkspace.id)
    await openResources(page)
    await datasetItem(page, DATASET_KEY).hover()
    await datasetItem(page, DATASET_KEY).locator('[data-tour="resource-delete"]').click()

    const confirm = page.getByRole('dialog').filter({ hasText: `Delete "${DATASET_KEY}"?` })
    await expect(confirm).toContainText('permanently deleted')
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(datasetItem(page, DATASET_KEY)).toBeVisible()

    await datasetItem(page, DATASET_KEY).hover()
    await datasetItem(page, DATASET_KEY).locator('[data-tour="resource-delete"]').click()
    await confirm.getByRole('button', { name: 'Delete dataset' }).click()

    await expect(datasetItem(page, DATASET_KEY)).toHaveCount(0)
    await expect(page.locator('.rs-empty')).toBeVisible()
    expect(await api.listResources(loadedWorkspace.id)).toEqual([])
  })
})
