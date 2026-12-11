import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, store } from './plensHelpers.ts'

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
  await page.getByRole('radio', { name: 'Blank' }).check()
  await page.getByRole('button', { name: /^Start the \d{4} budget$/ }).click()
  const grid = page.getByRole('grid')
  await expect(grid).toBeVisible()

  // Keyboard: a new row, its account, its pattern and its amount.
  await page.getByRole('button', { name: 'Add row' }).click()
  await grid.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('combobox', { name: 'Account' }).selectOption({ label: 'Income : Work : Salary' })
  // Stored as a line once it has an account: its month cells fill in.
  await expect(
    grid
      .getByRole('row', { name: /Salary/ })
      .getByRole('gridcell')
      .nth(6),
  ).toHaveText('$0')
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

test('start next year from a template, then the year after from next year’s draft', async ({ page }) => {
  await installFsaMock(page, {})
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await seed(page)
  // Give Groceries the essential-living role, so the template finds it.
  await store(page, 'command', 'accounts', 'patchAccount', { id: ids.groceries, role: 'essential-living' })
  await openPage(page, 'Next Year')
  await page.getByRole('radio', { name: 'From a template' }).check()
  await page.getByLabel('Template', { exact: true }).selectOption('renting')
  await page.getByRole('button', { name: /^Start the \d{4} budget$/ }).click()
  await expect(page.getByText(/No account has these roles yet/)).toBeVisible()
  const grid = page.getByRole('grid')
  await expect(grid.getByRole('row', { name: /Groceries/ })).toContainText('$7,200')

  await page.getByRole('tab', { name: /the year after/ }).click()
  await expect(page.getByRole('radio', { name: /budget, rolled forward$/ })).toBeChecked()
  await page.getByLabel('Raise amounts by').fill('10%')
  await page.getByLabel('Raise amounts by').press('Enter')
  await page.getByRole('button', { name: /^Start the \d{4} budget$/ }).click()
  await expect(grid.getByRole('row', { name: /Groceries/ })).toContainText('$7,920')
})

test('a long budget scrolls inside its grid, with both scroll bars on screen', async ({ page }) => {
  await installFsaMock(page, {})
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await seed(page)
  await openPage(page, 'Next Year')
  await page.getByRole('radio', { name: 'Blank' }).check()
  await page.getByRole('button', { name: /^Start the \d{4} budget$/ }).click()
  const grid = page.getByRole('grid')
  await page.getByRole('button', { name: 'Add row' }).click()
  const lines = Array.from({ length: 40 }, (_, i) => `Expenses : Food : Groceries\t\tLine ${i + 1}\tMonthly\t${i + 1}0`)
  await paste(page, `${lines.join('\n')}\n`)
  await expect(grid.getByRole('row')).toHaveCount(41)

  // The grid's frame is the scroller: taller and wider than it shows, and its bottom edge (where the horizontal
  // scroll bar is) inside the window, so neither bar needs the page scrolled to reach it.
  const frame = grid.locator('..')
  const box = await frame.evaluate((el) => ({
    bottom: el.getBoundingClientRect().bottom,
    right: el.getBoundingClientRect().right,
    tall: el.scrollHeight > el.clientHeight,
    wide: el.scrollWidth > el.clientWidth,
  }))
  const viewport = page.viewportSize()!
  expect(box.tall).toBe(true)
  expect(box.wide).toBe(true)
  expect(box.bottom).toBeLessThanOrEqual(viewport.height)
  expect(box.right).toBeLessThanOrEqual(viewport.width)
  // The Add row button below the grid is on screen too.
  await expect(page.getByRole('button', { name: 'Add row' })).toBeInViewport()
})
