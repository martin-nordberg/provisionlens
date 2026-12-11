import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { createFile } from './plensHelpers.ts'
import { untippedLabels } from './tipsCheck.ts'

// FR-ROLE-5, FR-ROLE-6, FR-ROLE-9: roles and role attributes in the account editor.

const tree = (page: Page) => page.getByRole('list', { name: /accounts and categories$/ })
const item = (page: Page, name: string) => tree(page).getByRole('listitem', { name, exact: true })

async function add(page: Page, kind: 'account' | 'category', name: string, under?: string) {
  if (under) await page.getByRole('button', { name: `Add ${kind} to ${under}` }).click()
  else await page.getByRole('button', { name: 'New category' }).click()
  const field = page.getByLabel(kind === 'account' ? 'New account' : 'New category')
  await field.fill(name)
  await field.press('Enter')
  await expect(item(page, name)).toBeVisible()
}

/** Opens an item's side panel: an account's properties button (unless it's open already), or a category's name. */
async function select(page: Page, name: string) {
  const row = item(page, name)
  const target = row
    .getByRole('button', { name: `${name} properties`, exact: true })
    .or(row.getByRole('button', { name, exact: true }))
    .first()
  if ((await target.getAttribute('aria-pressed')) !== 'true') await target.click()
}

test('set roles and attributes, use a category default, and confirm a role change that breaks a link', async ({
  page,
}) => {
  await installFsaMock(page)
  await page.goto('/')
  await createFile(page, undefined)
  await openPage(page, 'Setup', 'Accounts and categories')

  // A category's default role goes to new accounts in it.
  await add(page, 'category', 'Property')
  await select(page, 'Property')
  await page.getByLabel('Default role').selectOption('primary-home') // a role saves at once
  await add(page, 'account', 'House', 'Property')
  await expect(item(page, 'House').getByTestId('role-label')).toHaveText('Primary home')

  // Role attributes: a cost basis typed as an amount.
  await select(page, 'House')
  await expect(page.getByLabel('Role', { exact: true })).toHaveValue('primary-home')
  await page.getByLabel('Cost basis (optional)').fill('250,000')
  await page.getByLabel('Cost basis (optional)').press('Enter') // parses the amount and saves
  await expect(page.getByLabel('Cost basis (optional)')).toHaveValue('$250,000.00')
  await expect(page.getByRole('button', { name: 'Reset' })).toBeDisabled()

  // A mortgage with a rate, a payment and a link to the house.
  await page.getByRole('link', { name: 'Liabilities' }).click()
  await add(page, 'category', 'Loans')
  await add(page, 'account', 'Home loan', 'Loans')
  await select(page, 'Home loan')
  await page.getByLabel('Role', { exact: true }).selectOption('mortgage')
  await page.getByLabel('Interest rate').fill('6.25')
  await page.getByLabel('Monthly principal and interest').fill('2100')
  await page.getByLabel('Monthly principal and interest').press('Tab')
  await page.getByLabel('Secured by (optional)').selectOption({ label: 'House' })
  expect(await untippedLabels(page)).toEqual([])
  // The payment is principal and interest only; escrow is budgeted on its own lines.
  await page.locator('label', { hasText: 'Monthly principal and interest' }).hover()
  await expect(page.getByRole('tooltip')).toContainText('without escrow', { timeout: 10_000 })
  await page.mouse.move(0, 0)
  await expect(item(page, 'Home loan').getByTestId('role-label')).toHaveText('Mortgage')
  // Leaving the account saves its attributes.
  await select(page, 'Loans')

  // The values come back from the store.
  await openPage(page, 'Setup', 'Vendors')
  await openPage(page, 'Setup', 'Accounts and categories')
  await page.getByRole('link', { name: 'Liabilities' }).click()
  await select(page, 'Home loan')
  await expect(page.getByLabel('Interest rate')).toHaveValue('6.25')
  await expect(page.getByLabel('Monthly principal and interest')).toHaveValue('$2,100.00')

  // Changing the house to a vehicle lists what breaks, and asks first.
  await page.getByRole('link', { name: 'Assets' }).click()
  await select(page, 'House')
  // Cancel keeps the role.
  await page.getByLabel('Role', { exact: true }).selectOption('vehicle')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel('Role', { exact: true })).toHaveValue('primary-home')
  await expect(item(page, 'House').getByTestId('role-label')).toHaveText('Primary home')
  await page.getByLabel('Role', { exact: true }).selectOption('vehicle')
  const notice = page.getByRole('alert').filter({ hasText: 'Change the role to Vehicle?' })
  await expect(notice).toContainText('It drops: cost basis.')
  await expect(notice).toContainText("Home loan links to this account as its secured by, which can't be Vehicle.")
  await page.getByRole('button', { name: 'Change role' }).click()
  await expect(item(page, 'House').getByTestId('role-label')).toHaveText('Vehicle')
})
