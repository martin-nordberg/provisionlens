import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock, readDisk, setPickers } from './fsaMock.ts'
import { createFile, plensMenu, store } from './plensHelpers.ts'

// FR-MIG-2, FR-STO-8, FR-STO-9: a household YAML imported into the .plens file's plan, and exported back.

test('import a household YAML into the file, then export the plan', async ({ page }) => {
  const yaml = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8')
  await installFsaMock(page, { 'full.yaml': yaml })
  await page.goto('/?e2e')
  await createFile(page, undefined)

  await setPickers(page, { open: 'full.yaml' })
  await plensMenu(page, 'Import household YAML into this file…')
  const dialog = page.getByRole('dialog', { name: 'Import full.yaml' })
  // A new ledger has no Roth IRA yet: the import offers to create one with the role.
  await expect(dialog.getByRole('combobox').first()).toHaveValue('')
  await expect(dialog.getByRole('combobox')).toHaveCount(7)
  await dialog.getByRole('button', { name: 'Import' }).click()
  await expect(page.getByText(/Imported the plan from full\.yaml, with \d+ new accounts/)).toBeVisible()

  const plan = await store<{ doc: { scenarios: { accounts: { ledgerAcctId?: string }[] }[] } } | null>(
    page,
    'request',
    'planGet',
    {},
  )
  expect(plan?.doc.scenarios[0]?.accounts.every((a) => a.ledgerAcctId)).toBe(true)
  const accounts = await store<{ name: string; role: string }[]>(page, 'query', 'accounts', 'findAccountsAll')
  expect(accounts.some((a) => a.role === 'traditional-ira')).toBe(true)

  await setPickers(page, { save: 'Exported.yaml' })
  await plensMenu(page, 'Export plan as YAML…')
  await expect.poll(async () => (await readDisk(page, 'Exported.yaml')) ?? '').toContain('ledgerAcctId:')
  expect(await readDisk(page, 'Exported.yaml')).toContain('schemaVersion: 4')
})
