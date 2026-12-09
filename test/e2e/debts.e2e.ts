import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P15.3 [FR-GOAL-7, FR-ROLE-5]: Debts lists the ledger's loans with their facts; a scenario overrides a payment, the
// home's payoff follows, and "Save to the account" writes it to the loan's role, ending the override.

async function trySample(page: Page, title: string) {
  await page.goto('/?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: title })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

test('a loan’s payment overridden in a scenario, then saved to its account', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await trySample(page, 'Dana, 38: single parent')
  await openPage(page, 'Setup')
  const nav = page.getByRole('navigation', { name: 'Setup sections' })
  const go = (name: string) => nav.getByRole('link', { name: new RegExp(`^${name}( \\(incomplete\\))?$`) }).click()

  await go('Home')
  const note = page.getByTestId('mortgage-note')
  await expect(note).toContainText('Paid off in')
  const before = await note.textContent()

  await go('Debts')
  const loans = page.getByRole('grid', { name: 'Loans from the ledger' })
  await expect(loans).toContainText('Mortgage')
  await expect(loans).toContainText('In the plan')
  await page.getByRole('button', { name: 'Override mortgage: payment in this scenario' }).click()
  const payment = page.getByLabel('Mortgage: payment')
  await payment.fill('1500')
  await payment.press('Enter')
  const facts = page.getByTestId('loan-facts').filter({ hasText: 'Mortgage: payment' })
  await expect(facts).toContainText('Overridden in this scenario.')
  await expect(facts).toContainText('The ledger’s is $960')

  await go('Home')
  await expect(note).toContainText('$1,500')
  expect(await note.textContent()).not.toBe(before)

  await go('Debts')
  await facts.getByRole('button', { name: 'Save to the account' }).click()
  await expect(facts).not.toContainText('Overridden in this scenario.')
  await expect(facts.locator('[data-ledger-value="ledger"]').nth(2)).toContainText('$1,500')
})
