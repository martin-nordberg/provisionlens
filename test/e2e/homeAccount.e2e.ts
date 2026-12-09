import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P15.4 [FR-ROLE-5, FR-BUD-23]: Home takes its value and basis from the home's account and its costs from the budget;
// a scenario overrides the value, and "Use the ledger's" goes back.

async function trySample(page: Page, title: string) {
  await page.goto('/?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: title })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

test('the home’s value from its account, overridden in a scenario and back; costs from the budget', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await trySample(page, 'Dana, 38: single parent')
  await openPage(page, 'Setup')
  await page
    .getByRole('navigation', { name: 'Setup sections' })
    .getByRole('link', { name: /^Home( \(incomplete\))?$/ })
    .click()
  const main = page.getByRole('main')
  await expect(main.locator('[data-ledger-value="ledger"]').first()).toContainText('$222,789')
  await expect(main).toContainText('$147,000') // the account's cost basis
  // Property tax: $95 a month in this year's budget, 3% more in next year's.
  await expect(main).toContainText('Property tax$1,174from the budget')
  await page.getByRole('button', { name: 'Override value today in this scenario' }).click()
  const value = page.getByLabel('Value today')
  await value.fill('250000')
  await value.press('Enter')
  await expect(main).toContainText('Overridden in this scenario.')
  await page.getByRole('button', { name: 'Use the ledger’s' }).click()
  await expect(main).not.toContainText('Overridden in this scenario.')
  await expect(main.locator('[data-ledger-value="ledger"]').first()).toContainText('$222,789')
})
