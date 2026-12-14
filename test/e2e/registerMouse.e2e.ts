import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { id, ids, seed } from './ledgerSeed.ts'
import { createFile, store } from './plensHelpers.ts'

// FR-LED-1, FR-LED-3, FR-UI-31: the register by mouse, as in Checquery: placeholders by account type, a pencil to
// edit a transaction or a balance check, and a checkbox that confirms a date's balance.

const rows = (page: Page) => page.getByRole('grid', { name: 'Register' }).locator('tbody tr[id^="register-row-"]')
const open = (page: Page, acct: string) =>
  page.evaluate((a) => {
    location.hash = `#/past/register/${a}`
  }, acct)

test('placeholders, pencils, and the balance checkbox', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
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
  await editor.getByRole('button', { name: 'Save and add another' }).click()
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

test('a row opened near the bottom scrolls its whole editor into view', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await seed(page)
  // More rows than fit on the screen.
  for (let i = 1; i <= 40; i++)
    await store(page, 'command', 'transactions', 'createTransaction', {
      id: id('trxn', `bottom${String(i).padStart(2, '0')}x`),
      date: `2026-02-${String(Math.ceil(i / 2)).padStart(2, '0')}`,
      description: `Purchase ${i}`,
      entries: [
        { acctId: ids.groceries, debit: 100 * i },
        { acctId: ids.checking, credit: 100 * i },
      ],
    })
  await open(page, ids.checking)
  await expect(rows(page)).toHaveCount(40)

  // The oldest row is the last; bring it just into view at the bottom, then open it.
  const last = rows(page).last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  await last.getByRole('button', { name: /^Edit the transaction/ }).click()

  const editor = page.getByRole('group', { name: 'Edit transaction' })
  await expect(editor.getByLabel('Date', { exact: true })).toHaveValue('2026-02-01')
  // All of it, down to its buttons, not just the Date field that has the focus.
  await expect(editor).toBeInViewport({ ratio: 1 })
  await expect(editor.getByRole('button', { name: 'Cancel' })).toBeInViewport()
})

test('a date can be picked from the calendar, or typed', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await seed(page)
  await open(page, ids.checking)
  await page.getByRole('button', { name: 'New transaction' }).click()
  const editor = page.getByRole('group', { name: 'New transaction' })
  const date = editor.getByLabel('Date', { exact: true })

  // Typing still works, with the field's shortcuts.
  await date.fill('2026-03-10')
  await date.blur()
  await expect(date).toHaveValue('2026-03-10')

  // The calendar opens on the field's month and fills the field with the day picked.
  await editor.getByRole('button', { name: 'Open the calendar' }).click()
  const calendar = page.getByRole('dialog')
  await expect(calendar.getByRole('grid')).toBeVisible()
  await calendar.getByRole('button', { name: /March 21(st)?, 2026/ }).click()
  await expect(calendar).toHaveCount(0)
  await expect(date).toHaveValue('2026-03-21')
  await expect(date).toBeFocused()

  // From the keyboard: Alt+↓ opens it on the field's day, arrows move, Enter picks, and focus returns to the field.
  await date.press('Alt+ArrowDown')
  await expect(calendar.getByRole('grid')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(calendar).toHaveCount(0)
  await expect(date).toHaveValue('2026-03-22')
  await expect(date).toBeFocused()

  // It saves like a typed date.
  await editor.getByLabel('Vendor').fill('Corner Grocer')
  await editor.getByLabel('Line 1 Payment').fill('12')
  await editor.getByRole('button', { name: 'Save and add another' }).click()
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).first()).toContainText('Mar 22, 2026')
})

test('the new transaction dialog: day arrows, Save and close, repeat the prior transaction, the date remembered', async ({
  page,
}) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await seed(page)
  await open(page, ids.checking)
  await page.getByRole('button', { name: 'New transaction' }).click()
  const editor = page.getByRole('group', { name: 'New transaction' })
  const date = editor.getByLabel('Date', { exact: true })

  // The arrows beside the calendar move the date a day.
  await date.fill('2026-02-28')
  await date.blur()
  await editor.getByRole('button', { name: 'Next day' }).click()
  await expect(date).toHaveValue('2026-03-01')
  await editor.getByRole('button', { name: 'Previous day' }).click()
  await editor.getByRole('button', { name: 'Previous day' }).click()
  await expect(date).toHaveValue('2026-02-27')

  // Repeat the prior transaction waits for a vendor.
  const repeat = editor.getByRole('button', { name: 'Repeat the prior transaction' })
  await expect(repeat).toBeDisabled()
  await editor.getByLabel('Vendor').fill('Corner Grocer')
  await editor.getByLabel('Description').fill('Weekly shop')
  await editor.getByLabel('Line 1 Payment').fill('42.50')
  // Save and close saves and closes the dialog.
  await editor.getByRole('button', { name: 'Save and close' }).click()
  await expect(editor).toHaveCount(0)
  await expect(rows(page)).toHaveCount(1)

  // Next time: the date is the last one added, and the vendor's last transaction can be repeated.
  await page.getByRole('button', { name: 'New transaction' }).click()
  await expect(date).toHaveValue('2026-02-27')
  await editor.getByLabel('Number').fill('101')
  await editor.getByLabel('Vendor').fill('Corner Grocer')
  await expect(repeat).toBeEnabled()
  await repeat.click()
  await expect(editor.getByLabel('Description')).toHaveValue('Weekly shop')
  await expect(editor.getByLabel('Line 1 Payment')).toHaveValue('42.50')
  await expect(editor.getByLabel('Number')).toHaveValue('101')
  // Changing anything but the date, number or vendor turns it off.
  await editor.getByLabel('Description').fill('Big shop')
  await expect(repeat).toBeDisabled()
  await editor.getByRole('button', { name: 'Cancel' }).click()

  // Away and back: the register still starts at the last date added.
  await open(page, ids.groceries)
  await open(page, ids.checking)
  await page.getByRole('button', { name: 'New transaction' }).click()
  await expect(date).toHaveValue('2026-02-27')
})
