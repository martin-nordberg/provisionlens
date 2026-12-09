import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P15.6 [FR-RET-7, FR-ROLE-5]: Other income takes a pension from its income account. A scenario overrides its
// monthly payment, and "Use the ledger's" goes back; the ledger's payments sit beside what the plan expects.

async function trySample(page: Page, title: string) {
  await page.goto('/?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: title })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

test('a pension from its income account, overridden in a scenario and back', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await trySample(page, 'Walt and June: a teacher’s pension')
  await openPage(page, 'Setup')
  await page
    .getByRole('navigation', { name: 'Setup sections' })
    .getByRole('link', { name: /^Other income( \(incomplete\))?$/ })
    .click()
  const pension = page.getByRole('region', { name: 'Pension (June)' })
  // $3,100 a month today, paid since two years before with a 3% COLA: $2,922 at the first payment.
  await expect(pension.locator('[data-ledger-value="ledger"]').first()).toContainText('$2,922')
  await expect(pension.getByTestId('received')).toContainText('the plan expects $37,200')
  await expect(pension.getByLabel('Pension (June): owner')).toHaveValue('person2')
  await pension.getByRole('button', { name: 'Override Pension (June): monthly payment in this scenario' }).click()
  const monthly = pension.getByLabel('Pension (June): monthly payment')
  await monthly.fill('3000')
  await monthly.press('Enter')
  await expect(pension).toContainText('Overridden in this scenario.')
  await expect(pension).toContainText('One figure is this scenario’s, not the account’s.')
  await pension.getByRole('button', { name: 'Use the ledger’s' }).click()
  await expect(pension).not.toContainText('Overridden in this scenario.')
  await expect(pension.locator('[data-ledger-value="ledger"]').first()).toContainText('$2,922')
  // Left out of the scenario, its facts go.
  await pension.getByLabel('Pension (June): in this scenario').click()
  await expect(pension.getByLabel('Pension (June): owner')).toHaveCount(0)
})
