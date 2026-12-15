import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { go, openReportLedger } from './reportSeed.ts'

// FR-RPT-1, FR-RPT-3, FR-RPT-5, FR-RPT-6, FR-RPT-7, FR-UI-22: the report template on the Income Statement — grouping,
// comparison, drill-down from a total to the transactions behind it (whose total matches), CSV export and saved
// views. Values are from test/fixtures/reports/reportLedger.ts.

test('drill from a report total to its transactions, and export CSV', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/income-statement?period=2026')
  await expect(page.getByTestId('income-total')).toHaveText('$8,415.00')
  await expect(page.getByTestId('expenses-total')).toHaveText('$4,270.00')
  await expect(page.getByTestId('net-income')).toHaveText('$4,145.00')

  // Drill from the expenses total: ten transactions, adding up to the total, with the trail back.
  await page.getByTestId('expenses-total').getByRole('link').click()
  await expect(page.getByRole('heading', { name: 'Expenses, 2026', level: 2 })).toBeVisible()
  await expect(page.getByTestId('transactions-total')).toHaveText('$4,270.00')
  await expect(page.getByTestId('transaction-row')).toHaveCount(10)
  const crumbs = page.getByTestId('breadcrumbs')
  await expect(crumbs).toContainText('Income Statement 2026')
  await crumbs.getByRole('link', { name: 'Income Statement 2026' }).click()
  await expect(page.getByTestId('net-income')).toHaveText('$4,145.00')

  // Group by vendor and drill into one vendor's groceries.
  await page.getByLabel('Group by').selectOption('vendor')
  await expect(page).toHaveURL(/group=vendor/)
  const grocer = page.getByRole('row', { name: /^Collapse Corner Grocer/ })
  await expect(grocer).toContainText('$200.00')
  await grocer.getByRole('link', { name: '$200.00' }).click()
  await expect(page.getByTestId('transaction-row')).toHaveCount(2)
  await expect(page.getByTestId('transactions-total')).toHaveText('$200.00')
  await page.goBack()

  // Compare with last year: both years, the change and the percentage. (A custom range of the whole year, since
  // this year compared with last is only to today's date.)
  await page.getByLabel('Group by').selectOption('tree')
  await page.getByRole('button', { name: 'Custom' }).click()
  await page.getByLabel('To', { exact: true }).fill('2026-12-31')
  await page.getByLabel('Compare with').selectOption('last-year')
  const food = page.getByRole('row', { name: /^Collapse Food/ })
  await expect(food).toContainText('$245.00')
  await expect(food).toContainText('$100.00')
  await expect(food).toContainText('$145.00')
  await expect(food).toContainText('145%')

  // Collapse a group, then hide zero rows.
  await page.getByRole('button', { name: 'Collapse Food' }).click()
  await expect(page.getByRole('link', { name: 'Groceries', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Expand Food' }).click()
  await expect(page.getByRole('link', { name: 'Interest', exact: true })).toBeVisible()
  await page.getByLabel('Hide zero rows').check()
  await expect(page.getByRole('link', { name: 'Interest', exact: true })).toHaveCount(0)

  // CSV of the table as shown.
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('Income Statement Jan 1 – Dec 31, 2026.csv')
  const csv = await readFile((await file.path())!, 'utf8')
  const lines = csv.trim().split('\r\n')
  expect(lines[0]).toBe(',"Jan 1 – Dec 31, 2026","Jan 1 – Dec 31, 2025",Change,Change %')
  expect(lines).toContain('    Groceries,200.00,100.00,100.00,100.0%')
  expect(lines).toContain('Total expenses,4270.00,1400.00,2870.00,205.0%')
  expect(lines.at(-1)).toBe('Net income (income − expenses),4145.00,2800.00,1345.00,48.0%')
  expect(csv).not.toContain('Interest')
})

test('a saved view reopens the report as it was filtered', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/income-statement?period=2026-Q1&group=role')
  await page.getByRole('button', { name: 'Save view…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Save view' })
  await dialog.getByLabel('Name').fill('Q1 by role')
  await dialog.getByLabel('Show on the Dashboard').check()
  await dialog.getByRole('button', { name: 'Save' }).click()

  // Pinned to the Dashboard and to the Past menu.
  await go(page, '#/')
  await page.getByRole('region', { name: 'Saved views' }).getByRole('link', { name: 'Q1 by role' }).click()
  await expect(page).toHaveURL(/period=2026-Q1/)
  await expect(page.getByLabel('Group by')).toHaveValue('role')
  await go(page, '#/past/balance-sheet')
  await page.getByRole('button', { name: 'Past pages' }).click()
  await page.getByRole('menuitem', { name: 'Q1 by role' }).click()
  await expect(page).toHaveURL(/income-statement\?period=2026-Q1&group=role/)

  // Deleted from the Past page.
  await go(page, '#/past')
  await page.getByRole('button', { name: 'Delete the view Q1 by role' }).click()
  await expect(page.getByRole('region', { name: 'Saved views' })).toHaveCount(0)
})

test('multi-period statements, year over year and monthly averages', async ({ page }) => {
  await openReportLedger(page)
  // The Income Statement by month: twelve months of 2025 and their total.
  await go(page, '#/past/income-statement?period=2025')
  await page.getByLabel('Columns').selectOption('months')
  await expect(page).toHaveURL(/columns=months/)
  const table = page.getByRole('table', { name: 'Income Statement 2025 by month' })
  await expect(table.locator('thead').getByRole('columnheader')).toHaveText([
    'Account',
    ...'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '),
    'Total',
  ])
  await expect(page.getByTestId('net-income')).toHaveText('$0.00') // January
  await expect(page.getByRole('row', { name: /^Net income/ })).toContainText('$2,800.00')

  // The Balance Sheet at the end of each of the last 3 years.
  await go(page, '#/past/balance-sheet?period=2025&columns=years-3')
  await expect(page.getByRole('row', { name: /^Net worth/ })).toContainText('$103,800.00')

  // Year over year: 2025 against 2024 (a past year, so whole years).
  await go(page, '#/past/year-over-year?period=2025&years=1')
  await expect(page.getByRole('row', { name: /^Total expenses/ })).toContainText('$1,400.00')

  // Monthly averages: the span is the complete months before this one.
  await go(page, '#/past/monthly-averages?months=3')
  await expect(page.getByTestId('averages-span')).toContainText('–')
  await expect(page.getByRole('columnheader', { name: 'Median month' })).toBeVisible()
})
