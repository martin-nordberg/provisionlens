import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { ids, seed } from './ledgerSeed.ts'
import { createFile } from './plensHelpers.ts'

// FR-LED-1, FR-LED-3, FR-UI-31: the register by mouse, as in Checquery: placeholders by account type, a pencil to
// edit a transaction or a balance check, and a checkbox that confirms a date's balance.

const rows = (page: Page) => page.getByRole('grid', { name: 'Register' }).locator('tbody tr[id^="register-row-"]')
const open = (page: Page, acct: string) =>
  page.evaluate((a) => {
    location.hash = `#/past/register/${a}`
  }, acct)

test('placeholders, pencils, and the balance checkbox', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('./?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await seed(page)
  await open(page, ids.checking)
  await expect(page.getByRole('heading', { name: 'Bank : Checking' })).toBeVisible()

  // Placeholders for a bank account.
  await page.getByRole('button', { name: 'New transaction' }).click()
  const editor = page.getByRole('group', { name: 'New transaction' })
  await expect(editor.getByLabel('Number')).toHaveAttribute('placeholder', 'Check #')
  await expect(editor.getByLabel('Vendor')).toHaveAttribute('placeholder', 'Who you paid, or who paid you')
  await expect(editor.getByLabel('Line 1 account')).toHaveAttribute('placeholder', 'Category, e.g. Groceries')
  // A line's amounts, as Checquery worded them for a bank account.
  await expect(editor.getByLabel('Line 1 Payment')).toHaveAttribute('placeholder', 'Expense')
  await expect(editor.getByLabel('Line 1 Deposit')).toHaveAttribute('placeholder', 'Income')
  // The register's own account heads the lines, with the total worked out from them.
  await expect(editor.getByTestId('register-line')).toHaveText('Assets : Bank : Checking')
  await editor.getByLabel('Date', { exact: true }).fill('2026-01-05')
  await editor.getByLabel('Vendor').fill('Corner Grocer')
  await editor.getByLabel('Line 1 Payment').fill('50')
  await editor.getByLabel('Line 1 Payment').blur()
  await expect(editor.getByTestId('register-line')).toHaveText('Assets : Bank : Checking$50.00')
  await expect(editor.getByLabel('Line 1 Deposit')).toBeDisabled()
  await editor.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(rows(page)).toHaveCount(1)
  // Account comes before Vendor or description.
  await expect(page.getByRole('columnheader')).toHaveText([
    'Edit',
    'Date',
    'Number',
    'Account',
    'Vendor or description',
    'Payment',
    'Deposit',
    'Balance',
    'Confirm',
    'Review',
  ])
  await page.getByRole('group', { name: 'New transaction' }).getByRole('button', { name: 'Cancel' }).click()

  // The pencil opens the transaction; Delete… in the editor would remove it.
  const pencil = page.getByRole('button', { name: /^Edit the transaction Corner Grocer/ })
  const at = (await pencil.boundingBox())!
  await pencil.click()
  const edit = page.getByRole('group', { name: 'Edit transaction' })
  await expect(edit.getByLabel('Line 1 Payment')).toHaveValue('50.00')
  await expect(edit.getByRole('button', { name: 'Delete…' })).toBeVisible()
  await edit.getByRole('button', { name: 'Cancel' }).click()
  await expect(edit).toHaveCount(0)

  // Open and close with two clicks in one place: the X takes the pencil's place.
  await pencil.click()
  const close = page.getByRole('button', { name: 'Close without saving' })
  const xAt = (await close.boundingBox())!
  expect(Math.abs(xAt.x - at.x)).toBeLessThanOrEqual(2)
  expect(Math.abs(xAt.y - at.y)).toBeLessThanOrEqual(2)
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
  await expect(page.getByRole('group', { name: 'Edit transaction' })).toHaveCount(0)
  await expect(pencil).toBeVisible()

  // One click confirms the date's balance; "Balance confirmed" sits under Vendor or description.
  await page.getByRole('checkbox', { name: 'Confirm the balance of −$50.00 on Jan 5, 2026' }).click()
  const check = page.locator('tr[data-check]')
  await expect(check).toHaveAttribute('data-check', 'confirmed')
  await expect(check.locator('td').nth(4)).toContainText('Balance confirmed: −$50.00')
  await expect(page.getByRole('checkbox', { name: /^Confirm the balance/ })).toHaveCount(0)

  // The pencil edits the check: a different statement balance puts it out of balance; then delete it.
  await page.getByRole('button', { name: 'Edit the balance check for Jan 5, 2026' }).click()
  const checkEditor = page.getByRole('group', { name: 'Edit balance check' })
  await checkEditor.getByLabel('Statement balance').fill('-40')
  await checkEditor.getByRole('button', { name: 'Save' }).click()
  await expect(check).toHaveAttribute('data-check', 'out-of-balance')
  await page.getByRole('button', { name: 'Edit the balance check for Jan 5, 2026' }).click()
  await page.getByRole('group', { name: 'Edit balance check' }).getByRole('button', { name: 'Delete…' }).click()
  await page
    .getByRole('group', { name: 'Edit balance check' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(check).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /^Confirm the balance/ })).toHaveCount(1)

  // An expense log: its own placeholders, and no balance or checkbox columns.
  await open(page, ids.groceries)
  await expect(page.getByRole('heading', { name: 'Food : Groceries' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Confirm' })).toHaveCount(0)
  await expect(rows(page).first().locator('td')).toHaveCount(await page.getByRole('columnheader').count())
  await page.getByRole('button', { name: 'New transaction' }).click()
  const expense = page.getByRole('group', { name: 'New transaction' })
  await expect(expense.getByLabel('Line 1 account')).toHaveAttribute('placeholder', 'Paid from, e.g. Credit card')
  await expect(expense.getByLabel('Line 1 Spent')).toHaveAttribute('placeholder', 'Expense')
  await expect(expense.getByLabel('Line 1 Refund')).toHaveAttribute('placeholder', 'Refund')
})
