import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { id, ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, store } from './plensHelpers.ts'
import { untippedLabels } from './tipsCheck.ts'

// FR-LED-10: a paycheck entered from its template. FR-LED-9: a revaluation against Net Worth.

test('set up a paycheck template and enter a paycheck from it', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await seed(page)
  const patch = (acctId: string, role: string, roleAttrs: object = {}) =>
    store(page, 'command', 'accounts', 'patchAccount', { id: acctId, role, roleAttrs })
  await patch(ids.checking, 'checking')
  await patch(ids.salary, 'wages', { owner: 'person1', employer: 'Acme' })
  await patch(ids.federal, 'federal-income-tax')

  await openPage(page, 'Setup', 'Paychecks')
  const card = page.getByRole('region', { name: 'Paycheck from Acme' })
  await card.getByLabel('Gross pay').fill('3,000')
  await expect(card.getByLabel('Net pay to')).toHaveValue(ids.checking)
  await card.getByRole('button', { name: 'Add a deduction' }).click()
  await card.getByLabel('Deduction 1', { exact: true }).selectOption({ label: 'Federal (Federal income tax)' })
  await card.getByLabel('Deduction 1 amount').fill('412.50')
  await card.getByLabel('Deduction 1 amount').press('Tab')
  await expect(card.getByTestId('net-pay')).toHaveText('$2,587.50')
  expect(await untippedLabels(page)).toEqual([])
  await card.getByRole('button', { name: 'Save template' }).click()
  await expect(card.getByRole('button', { name: 'Save template' })).toBeDisabled()

  await card.getByLabel('Pay date').fill('2025-03-14')
  await card.getByLabel('Pay date').press('Tab')
  await card.getByRole('button', { name: 'Enter paycheck' }).click()
  await expect(page.getByText('Entered the')).toBeVisible()

  // The paycheck is one split transaction: net pay in Checking, gross in Salary.
  await page.evaluate((acct) => {
    location.hash = `#/past/register/${acct}`
  }, ids.checking)
  const row = page.getByRole('row').filter({ hasText: 'Paycheck from Acme' })
  await expect(row).toContainText('2,587.50')
  await expect(row).toContainText('Split')
})

test('revalue a vehicle against Net Worth; only revaluable roles offer it', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await seed(page)
  const account = (key: string, name: string, role: string) =>
    store(page, 'command', 'accounts', 'createAccount', {
      id: id('acct', key),
      parentCtgId: ids.bank,
      acctType: 'ASSET',
      name,
      role,
    })
  await account('brokerage', 'Brokerage', 'taxable-brokerage')
  await account('car', 'Car', 'vehicle')
  await account('stuff', 'Stuff', 'other-asset')
  const open = async (key: string, heading: string) => {
    await page.evaluate(
      (acct) => {
        location.hash = `#/past/register/${acct}`
      },
      id('acct', key),
    )
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
  }
  // FR-LED-9: by role. Checking, investments and accounts with no role have no Revalue button at all.
  for (const [key, heading] of [
    ['checking', 'Bank : Checking'],
    ['brokerage', 'Bank : Brokerage'],
    ['stuff', 'Bank : Stuff'],
  ] as [string, string][]) {
    await open(key, heading)
    await expect(page.getByRole('button', { name: 'New transaction' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Revalue…' })).toHaveCount(0)
  }
  await open('car', 'Bank : Car')
  await page.getByRole('button', { name: 'Revalue…' }).click()
  await page.getByLabel('Value', { exact: true }).fill('12,345.67')
  await page.getByLabel('Value', { exact: true }).press('Tab')
  await expect(page.getByTestId('revaluation-change')).toHaveText('Change: +$12,345.67')
  expect(await untippedLabels(page)).toEqual([])
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Balance: $12,345.67')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'Revaluation' })).toContainText('Net Worth')
})
