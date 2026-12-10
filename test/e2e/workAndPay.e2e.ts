import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P15.7 [FR-BLD-1, FR-BLD-2, FR-LED-10]: Work and pay takes each adult's pay from their paycheck template; editing
// the template's gross pay moves the plan's salary with it.

async function trySample(page: Page, title: string) {
  await page.goto('/?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: title })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

const workAndPay = (page: Page) =>
  page
    .getByRole('navigation', { name: 'Setup sections' })
    .getByRole('link', { name: /^Work and pay( \(incomplete\))?$/ })

test('pay from the paycheck template, following an edit to it', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await trySample(page, 'Jordan and Casey: a young family')
  await openPage(page, 'Setup')
  await workAndPay(page).click()
  const main = page.getByRole('main')
  // $3,250 twice a month.
  await expect(main.locator('[data-ledger-value="ledger"]').first()).toContainText('$78,000')
  await expect(main.getByTestId('pay-source')).toContainText('$3,250 twice a month')
  const saving = main.getByTestId('linked-saving')
  await expect(saving).toContainText('6%') // the 401(k)'s share, from the template

  // A raise that has happened is a template edit.
  await page.getByRole('navigation', { name: 'Setup sections' }).getByRole('link', { name: 'Paychecks' }).click()
  const card = page.getByRole('region', { name: 'Paycheck from Salary (Jordan)' })
  await expect(card.getByLabel('Paid')).toHaveValue('semimonthly')
  await card.getByLabel('Gross pay').fill('3,500')
  await card.getByLabel('Gross pay').press('Tab')
  await card.getByRole('button', { name: 'Save template' }).click()
  await expect(card.getByRole('button', { name: 'Save template' })).toBeDisabled()

  await workAndPay(page).click()
  await expect(main.locator('[data-ledger-value="ledger"]').first()).toContainText('$84,000')
})
