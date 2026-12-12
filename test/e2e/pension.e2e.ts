import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P15.12 [Q23, FR-RET-7]: a pension with a pending choice. In the near-retirement sample, Chris's pension offers
// single life, joint and survivor at 50% and 100%, or a lump sum: Other income shows the options, the Retiring Years
// Console compares them and recommends one, and choosing an option writes it to the pension's account.

test('the Console compares a pending pension choice and recommends one; choosing it writes the account', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: 'Chris and Pat: near retirement' })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })

  // Other income: the pending choice, with its four options.
  await openPage(page, 'Setup', 'Other income')
  const choice = page.getByTestId('pension-choice').filter({ hasText: 'Pension (Chris): a pending choice.' })
  await expect(choice).toContainText('Pension (Chris): a pending choice.')
  await expect(choice.getByLabel('Pension (Chris), option 4: kind')).toHaveValue('lump-sum')

  // The Console: a recommendation among the options, with Explain's reasons.
  await openPage(page, 'Retiring Years', 'Console')
  await expect(page.getByTestId('recommendation')).toContainText('Claim at', { timeout: 60_000 })
  const decision = page.getByRole('region', { name: 'Pension decision: Pension (Chris)' })
  await expect(decision.getByTestId('pension-recommendation')).toContainText('Pension (Chris): take', {
    timeout: 90_000,
  })
  await expect(decision.locator('tbody tr')).toHaveCount(4)
  await expect(decision.locator('tr[data-best="true"]')).toHaveCount(1)
  await expect(decision.getByTestId('pension-explanation')).toContainText('pays as much as the lump sum')

  // Choose joint and 100% survivor: the account gets its payout and the choice is gone.
  await decision.getByRole('button', { name: 'Choose joint and 100% survivor for Pension (Chris)' }).click()
  await expect(page.getByRole('region', { name: 'Pension decision: Pension (Chris)' })).toHaveCount(0, {
    timeout: 60_000,
  })
  await openPage(page, 'Setup', 'Other income')
  await expect(page.getByTestId('pension-choice').filter({ hasText: 'Pension (Chris)' })).toHaveCount(0)
  const pension = page.getByRole('region', { name: 'Pension (Chris)' })
  await expect(pension.getByRole('status').first()).toHaveText('$2,020')
  await expect(page.getByLabel('Pension (Chris): survivor share')).toHaveCount(1)
})
