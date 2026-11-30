import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile } from './plensHelpers.ts'

// P7.4 [FR-BUD-13, FR-BUD-14]: build a small budget by keyboard and paste; the checks follow live.

async function paste(page: Page, text: string) {
  await page.getByRole('grid').evaluate((el, t) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', t)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, text)
}

test('build next year’s budget by keyboard and paste', async ({ page }) => {
  await installFsaMock(page, {})
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await seed(page)
  await openPage(page, 'Next Year')
  await page.getByRole('button', { name: 'Start a blank budget' }).click()
  const grid = page.getByRole('grid')
  await expect(grid).toBeVisible()

  // Keyboard: a new row, its account, its pattern and its amount.
  await page.getByRole('button', { name: 'Add row' }).click()
  await grid.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('combobox', { name: 'Account' }).selectOption({ label: 'Income : Work : Salary' })
  await expect(page.getByTestId('budget-net')).toHaveText('$0.00')
  await grid.focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.getByRole('combobox', { name: 'Pattern' }).selectOption({ label: 'Monthly' })
  await grid.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('5000')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('budget-net')).toHaveText('$60,000.00')

  // Paste two more lines from a spreadsheet, extending the grid.
  await page.getByRole('button', { name: 'Add row' }).click()
  await paste(page, 'Expenses : Food : Groceries\t\tFood\tMonthly\t600\nExpenses : Taxes : Federal\t\t\tMonthly\t400\n')
  await expect(page.getByTestId('budget-net')).toHaveText('$48,000.00')
  await expect(grid.getByRole('row')).toHaveCount(4) // heading and three lines

  // The inspector edits the selected line's pattern: groceries from monthly to twice a month.
  await grid
    .getByRole('row', { name: /Groceries/ })
    .getByRole('gridcell')
    .nth(13)
    .click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  await expect(inspector).toContainText('$600.00 monthly on the 1st')
  await inspector.getByLabel('Repeats').selectOption({ label: 'Twice a month' })
  await expect(inspector).toContainText('on the 1st and 15th')
  await expect(page.getByTestId('budget-net')).toHaveText('$40,800.00')

  // A month that comes up short is flagged.
  await grid
    .getByRole('row', { name: /Federal/ })
    .getByRole('gridcell')
    .nth(13)
    .click()
  await inspector.getByLabel('Kind').selectOption({ label: 'One-time' })
  await expect(inspector).toContainText('$400.00 on ')
  await inspector.getByLabel('Amount', { exact: true }).fill('20000')
  await inspector.getByLabel('Amount', { exact: true }).press('Enter')
  await expect(page.getByTestId('budget-short')).toHaveText('Short in Jun.')
})
