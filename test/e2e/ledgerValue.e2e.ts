import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { ids, seed, seedTransactions } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { openPlan, store, storedPlan } from './plensHelpers.ts'

// P15.1 [U8 in docs/unification.md, FR-LED-6, D: OQ-ROLE-11]: a ledger account's starting balance in Accounts in the
// plan comes from the ledger; a scenario can override it, go back to the ledger's, and undo both.

const yaml = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8')

type Saved = {
  scenarios: { accounts: { ledgerAcctId?: string; balance?: number; override?: { balance?: number } }[] }[]
}
const linkedEntry = async (page: Parameters<typeof storedPlan>[0]) =>
  ((await storedPlan(page)) as Saved).scenarios[0]!.accounts.find((a) => a.ledgerAcctId === ids.checking)

test('override a ledger balance in this scenario, use the ledger’s again, and undo both', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, yaml)
  await seed(page)
  await seedTransactions(page)
  await store(page, 'command', 'accounts', 'patchAccount', { id: ids.checking, role: 'checking' })

  await openPage(page, 'Setup', 'Accounts in the plan')
  await expect(page.getByRole('grid', { name: 'Accounts from the ledger' })).toContainText('Checking')
  const field = page.locator('[data-ledger-value]').filter({ hasText: 'Checking' })
  // $3,000 paycheck less $50 of groceries, the day before the base date.
  await expect(field).toContainText('$2,950')
  await expect(field).toContainText('from Checking, as of 2026-12-31')
  await expect(field.getByRole('link', { name: 'Checking' })).toHaveAttribute('href', /register/)

  // Override, then change the figure.
  await field.getByRole('button', { name: 'Override checking in this scenario' }).click()
  const input = page.getByRole('textbox', { name: 'Checking' })
  await expect(input).toHaveValue('$2,950')
  await input.fill('5000')
  await input.press('Enter')
  const overridden = page.locator('[data-ledger-value="overridden"]')
  await expect(overridden).toContainText('Overridden in this scenario.')
  await expect(overridden).toContainText('The ledger’s is $2,950')
  await expect.poll(() => linkedEntry(page)).toMatchObject({ override: { balance: 5000 } })
  await page.screenshot({ path: 'test-results/ledger-value.png', fullPage: true })

  // Back to the ledger's.
  await page.getByRole('button', { name: 'Use the ledger’s' }).click()
  await expect(page.locator('[data-ledger-value="ledger"]').filter({ hasText: 'Checking' })).toContainText('$2,950')
  // The scenario keeps no balance for it: it comes from the ledger [P15.2].
  await expect
    .poll(async () => {
      const e = await linkedEntry(page)
      return e && !('override' in e) && !('balance' in e)
    })
    .toBe(true)

  // Undo the reset, the new figure and the override, one at a time.
  await page.locator('main').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect(input).toHaveValue('$5,000')
  await page.keyboard.press('Control+z')
  await expect(input).toHaveValue('$2,950')
  await page.keyboard.press('Control+z')
  await expect(input).toHaveCount(0)
  await expect(page.locator('[data-ledger-value="ledger"]').filter({ hasText: 'Checking' })).toContainText('$2,950')
  await expect.poll(() => linkedEntry(page)).toBeUndefined()
})
