import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, store } from './plensHelpers.ts'

// FR-MIG-3: accounts and vendors exported from one file import into another, all or nothing, errors by line.

async function importFile(page: Page, name: string, buffer: Buffer) {
  await page
    .getByLabel('Accounts and vendors file to import')
    .setInputFiles({ name, mimeType: 'application/json', buffer })
}

test('export accounts and vendors from one file and import them into a new one', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await seed(page)
  await store(page, 'command', 'accounts', 'patchAccount', { id: ids.checking, role: 'checking', roleAttrs: {} })
  await openPage(page, 'Setup', 'Accounts and categories')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export…' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('accounts-and-vendors.json')
  const exported = readFileSync((await download.path())!)

  // A new, empty file.
  await createFile(page, undefined)
  await openPage(page, 'Setup', 'Accounts and categories')

  // A broken copy is refused, naming the line, and nothing is imported.
  const broken = Buffer.from(exported.toString().replace('"role":"checking"', '"role":"chequing"'))
  await importFile(page, 'broken.json', broken)
  const problems = page.getByRole('list', { name: 'Problems in the file' })
  await expect(problems.getByRole('listitem')).toHaveCount(1)
  await expect(problems).toContainText('account “Checking”: role: “chequing” isn’t a role this version knows.')
  const line = Number((await problems.textContent())?.match(/Line (\d+)/)?.[1])
  expect(broken.toString().split('\n')[line - 1]).toContain('"name":"Checking"')
  await page.getByRole('button', { name: 'Close' }).first().click()

  // The good file.
  await importFile(page, 'accounts-and-vendors.json', exported)
  await expect(page.getByTestId('exchange-summary')).toHaveText('Adds 4 accounts, 4 categories and 1 vendor.')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByText('Imported 4 accounts, 4 categories and 1 vendor')).toBeVisible()
  const tree = page.getByRole('list', { name: /accounts and categories$/ })
  await expect(tree.getByRole('listitem', { name: 'Checking', exact: true }).getByTestId('role-label')).toHaveText(
    'Checking',
  )
  await openPage(page, 'Setup', 'Vendors')
  await expect(page.getByRole('row').filter({ hasText: 'Corner Grocer' })).toContainText('Groceries')
})
