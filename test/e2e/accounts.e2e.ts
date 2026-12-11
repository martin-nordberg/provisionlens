import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { createFile, openFile, plensMenu } from './plensHelpers.ts'
import { untippedLabels } from './tipsCheck.ts'

// FR-LED-1, FR-LED-3, D: OQ-UI-12: Setup › Accounts and categories, and Vendors.

const tree = (page: Page) => page.getByRole('list', { name: /accounts and categories$/ })
const item = (page: Page, name: string) => tree(page).getByRole('listitem', { name, exact: true })

async function addCategory(page: Page, name: string, under?: string) {
  if (under) await page.getByRole('button', { name: `Add category to ${under}` }).click()
  else await page.getByRole('button', { name: 'New category' }).click()
  await page.getByLabel('New category').fill(name)
  await page.getByLabel('New category').press('Enter')
  await expect(item(page, name)).toBeVisible()
}

async function addAccount(page: Page, name: string, under: string) {
  await page.getByRole('button', { name: `Add account to ${under}` }).click()
  await page.getByLabel('New account').fill(name)
  await page.getByLabel('New account').press('Enter')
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

test('create, rename, move and delete categories and accounts', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/')
  await createFile(page, undefined)
  await openPage(page, 'Setup', 'Accounts and categories')

  await addCategory(page, 'Bank')
  await addAccount(page, 'Checking', 'Bank')
  await addCategory(page, 'Credit unions')
  await addAccount(page, 'Savings', 'Credit unions')

  // Names are unique within a parent.
  await addAccount(page, 'Spare', 'Bank')
  await page.getByRole('button', { name: 'Add account to Bank' }).click()
  await page.getByLabel('New account').fill('checking')
  await page.getByLabel('New account').press('Enter')
  await expect(page.getByText('There is already an account or category named “checking” here.')).toBeVisible()
  await page.getByLabel('New account').press('Escape')

  // Rename.
  await select(page, 'Checking')
  await page.getByLabel('Name', { exact: true }).fill('Everyday checking')
  await page.getByLabel('Name', { exact: true }).press('Enter') // Enter saves now
  await expect(item(page, 'Everyday checking')).toBeVisible()
  await expect(item(page, 'Checking')).toHaveCount(0)

  // Every input on the page has a tooltip [FR-UI-37].
  expect(await untippedLabels(page)).toEqual([])

  // Mark primary.
  await page.getByLabel('Primary account').check()
  await expect(item(page, 'Everyday checking').getByLabel('Primary')).toBeVisible()

  // The properties button is a toggle: a second click closes the side panel.
  const properties = item(page, 'Everyday checking').getByRole('button', { name: 'Everyday checking properties' })
  await expect(properties).toHaveAttribute('aria-pressed', 'true')
  await properties.click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0)
  await expect(properties).toHaveAttribute('aria-pressed', 'false')

  // Move an account to another category.
  await select(page, 'Savings')
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Bank' })
  await select(page, 'Everyday checking') // leaving the account saves it
  await expect(item(page, 'Bank').getByRole('listitem', { name: 'Savings' })).toBeVisible()

  // Move a category inside another; it can't go inside itself.
  await select(page, 'Credit unions')
  await expect(
    page.getByLabel('Category', { exact: true }).locator('option', { hasText: /^Credit unions$/ }),
  ).toHaveCount(0)
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Bank' })
  await select(page, 'Everyday checking')
  await expect(item(page, 'Bank').getByRole('listitem', { name: 'Credit unions' })).toBeVisible()

  // A category with children can't be deleted; an empty one can.
  await select(page, 'Bank')
  await page.getByRole('button', { name: 'Delete…' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('This category still has accounts or categories in it.')).toBeVisible()
  await select(page, 'Credit unions')
  await page.getByRole('button', { name: 'Delete…' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(item(page, 'Credit unions')).toHaveCount(0)

  // An unused account can be deleted.
  await select(page, 'Spare')
  await page.getByRole('button', { name: 'Delete…' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(item(page, 'Spare')).toHaveCount(0)

  // Each type has its own tree; the address keeps the type.
  await page.getByRole('navigation', { name: 'Account type' }).getByRole('link', { name: 'Expenses' }).click()
  await expect(page).toHaveURL(/type=EXPENSE/)
  await expect(item(page, 'Bank')).toHaveCount(0)
  await addCategory(page, 'Household')
  await addAccount(page, 'Groceries', 'Household')

  // An account's name opens its register.
  await item(page, 'Groceries').getByRole('link', { name: 'Groceries', exact: true }).click()
  await expect(page).toHaveURL(/#\/past\/register\/acct/)
  await expect(page.getByRole('grid', { name: 'Register' })).toBeVisible()
  await page.goBack()
  await expect(item(page, 'Groceries')).toBeVisible()

  await page.reload()
  await expect(page).toHaveURL(/type=EXPENSE/)
})

test('account details save when you leave them, and Reset puts back what is saved', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await openPage(page, 'Setup', 'Accounts and categories')
  await addCategory(page, 'Bank')
  await addAccount(page, 'Checking', 'Bank')
  await addAccount(page, 'Savings', 'Bank')
  const name = page.getByLabel('Name', { exact: true })
  const description = page.getByLabel('Description', { exact: true })

  // Reset puts back the stored values, and is off when nothing has changed.
  await select(page, 'Checking')
  const reset = page.getByRole('button', { name: 'Reset' })
  await expect(reset).toBeDisabled()
  await name.fill('Something else')
  await expect(reset).toBeEnabled()
  await reset.click()
  await expect(name).toHaveValue('Checking')
  await expect(reset).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)

  // Selecting another item saves.
  await description.fill('Everyday')
  await select(page, 'Savings')
  await select(page, 'Checking')
  await expect(description).toHaveValue('Everyday')

  // Switching the account type saves.
  await description.fill('Bills and pay')
  await page.getByRole('navigation', { name: 'Account type' }).getByRole('link', { name: 'Expenses' }).click()
  await page.getByRole('navigation', { name: 'Account type' }).getByRole('link', { name: 'Assets' }).click()
  await select(page, 'Checking')
  await expect(description).toHaveValue('Bills and pay')

  // Going to another Setup item saves.
  await name.fill('Main checking')
  await openPage(page, 'Setup', 'Vendors')
  await openPage(page, 'Setup', 'Accounts and categories')
  await expect(item(page, 'Main checking')).toBeVisible()

  // An empty name isn't saved: the other changes are, and a notice says so.
  await select(page, 'Main checking')
  await name.fill('')
  await description.fill('Joint')
  await select(page, 'Savings')
  await expect(page.getByText('A name can’t be empty, so it stays “Main checking”.')).toBeVisible()
  await select(page, 'Main checking')
  await expect(description).toHaveValue('Joint')

  // Ctrl+S saves the draft with the file; closing the file saves it too.
  await name.fill('Household checking')
  await page.keyboard.press('Control+s')
  await expect(item(page, 'Household checking')).toBeVisible()
  await select(page, 'Household checking')
  await description.fill('Closed with the file')
  await plensMenu(page, 'Close file')
  await openFile(page)
  await openPage(page, 'Setup', 'Accounts and categories')
  await select(page, 'Household checking')
  await expect(description).toHaveValue('Closed with the file')
})

test('create, rename and delete vendors with default accounts', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/')
  await createFile(page, undefined)
  await openPage(page, 'Setup', 'Accounts and categories')
  await page.getByRole('navigation', { name: 'Account type' }).getByRole('link', { name: 'Expenses' }).click()
  await addCategory(page, 'Household')
  await addAccount(page, 'Groceries', 'Household')

  await openPage(page, 'Setup', 'Vendors')
  await page.getByLabel('New vendor').fill('Corner Grocer')
  await page.getByLabel('Default account').selectOption({ label: 'Expenses : Household : Groceries' })
  await page.getByRole('button', { name: 'Add vendor' }).click()
  const row = page.getByRole('row', { name: /Corner Grocer/ })
  await expect(row).toContainText('Expenses : Household : Groceries')
  await expect(row).toContainText('Active')

  await row.getByRole('button', { name: 'Corner Grocer' }).click()
  const details = page.getByRole('form', { name: 'Vendor details' })
  await details.getByLabel('Name').fill('Corner Market')
  await details.getByLabel('Name').press('Enter') // Enter saves now
  await expect(page.getByRole('row', { name: /Corner Market/ })).toBeVisible()
  await details.getByLabel('Active').uncheck()
  await expect(page.getByRole('row', { name: /Corner Market/ })).toContainText('Inactive')
  await expect(details.getByRole('button', { name: 'Save' })).toHaveCount(0)

  // Changes save when you leave the vendor; Reset puts back what's saved.
  await page.getByLabel('New vendor').fill('Gas Co')
  await page.getByRole('button', { name: 'Add vendor' }).click()
  await page
    .getByRole('row', { name: /Corner Market/ })
    .getByRole('button', { name: 'Corner Market' })
    .click()
  await details.getByLabel('Matches in bank files').fill('CORNER MKT')
  await expect(details.getByRole('button', { name: 'Reset' })).toBeEnabled()
  await details.getByLabel('Description').fill('Throwaway')
  await details.getByRole('button', { name: 'Reset' }).click()
  await expect(details.getByLabel('Matches in bank files')).toHaveValue('')
  await details.getByLabel('Matches in bank files').fill('CORNER MKT')
  await page
    .getByRole('row', { name: /Gas Co/ })
    .getByRole('button', { name: 'Gas Co' })
    .click()
  await page
    .getByRole('row', { name: /Corner Market/ })
    .getByRole('button', { name: 'Corner Market' })
    .click()
  await expect(details.getByLabel('Matches in bank files')).toHaveValue('CORNER MKT')
  // An empty name isn't saved, and a notice says so.
  await details.getByLabel('Name').fill('')
  await openPage(page, 'Setup', 'Role map')
  await expect(page.getByText('A name can’t be empty, so it stays “Corner Market”.')).toBeVisible()
  await openPage(page, 'Setup', 'Vendors')
  await page
    .getByRole('row', { name: /Corner Market/ })
    .getByRole('button', { name: 'Corner Market' })
    .click()

  expect(await untippedLabels(page)).toEqual([])
  await details.getByRole('button', { name: 'Delete…' }).click()
  await details.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('row', { name: /Corner Market/ })).toHaveCount(0)
})
