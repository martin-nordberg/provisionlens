import { expect, test } from '@playwright/test'
import { go, openReportLedger } from './reportSeed.ts'

// RPT-LED-3 to RPT-LED-7, FR-RPT-6: each chart with its table equivalent and the fixture's totals
// (test/fixtures/reports/reportLedger.ts), today being Nov 30, 2026.

test('net worth and an account’s balance history', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/net-worth')
  await expect(page.getByRole('figure', { name: 'Net worth over time' })).toBeVisible()
  await expect(page.getByTestId('net-worth-latest')).toHaveText('$112,970.00')
  const table = page.getByRole('table', { name: /^Net Worth/ })
  await expect(table.getByRole('row', { name: /^Apr 30, 2026/ })).toContainText('$312,015.00')
  await expect(table.getByRole('row', { name: /^Dec 31, 2025/ })).toContainText('$103,800.00')
  // A month opens the balance sheet at its end.
  await table.getByRole('link', { name: 'Dec 31, 2025' }).click()
  await expect(page.getByTestId('net-worth')).toHaveText('$103,800.00')

  // Balance history: Visa's balance check is out by $5.00; a month's balance drills to its transactions.
  await go(page, '#/past/balance-history')
  await page.getByLabel('Account').selectOption({ label: 'Liabilities : Cards : Visa' })
  await expect(page.getByTestId('balance-check')).toContainText('Out by $5.00')
  await page.getByLabel('Account').selectOption({ label: 'Assets : Bank : Checking' })
  await expect(page.getByTestId('balance-check')).toContainText('Agrees')
  await page.getByRole('table', { name: 'Month-end balances' }).getByRole('link', { name: '$4,050.00' }).first().click()
  await expect(page.getByTestId('transactions-total')).toHaveText('$4,050.00')
})

test('spending by category drills down through the tree', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/spending?period=2026')
  await expect(page.getByTestId('spending-total')).toContainText('$4,270.00')
  const table = page.getByRole('table', { name: 'Spending 2026' })
  await expect(table.getByRole('row').nth(1)).toContainText('Taxes')
  await expect(table.getByRole('row').nth(1)).toContainText('65.6%') // 2,800 of 4,270
  await table.getByRole('button', { name: 'Food ›' }).click()
  await expect(page).toHaveURL(/ctg=/)
  await expect(page.getByTestId('spending-total')).toContainText('$245.00')
  await expect(page.getByRole('navigation', { name: 'Spending level' })).toContainText('Food')
  // The treemap shows the same rows.
  await page.getByRole('button', { name: 'treemap' }).click()
  await expect(
    page.getByRole('figure', { name: /Spending by category/ }).locator('.recharts-treemap-depth-1'),
  ).toHaveCount(2)
  // A leaf opens its transactions.
  await page
    .getByRole('table', { name: /Spending 2026/ })
    .getByRole('link', { name: '$200.00' })
    .click()
  await expect(page.getByTestId('transactions-total')).toHaveText('$200.00')
})

test('category trend and income vs. spending', async ({ page }) => {
  await openReportLedger(page)
  // 36 complete months before November 2026 hold everything in the fixture.
  await go(page, '#/past/income-vs-spending?months=36')
  const total = page.getByTestId('ivs-total')
  await expect(total).toContainText('$12,615.00') // 4,200 (2025) + 8,415 (2026)
  await expect(total).toContainText('$5,670.00') // 1,400 + 4,270
  await expect(total).toContainText('$6,945.00')

  await go(page, '#/past/category-trend')
  // By default the three biggest spending categories.
  await expect(page.getByRole('list', { name: 'Legend' })).toHaveText(/Taxes.*Giving.*Housing/) // giving includes Dec 2025's 500
  await page.getByRole('button', { name: /Categories/ }).click()
  await page.getByRole('button', { name: 'Housing', exact: true }).click()
  await page.getByRole('button', { name: 'Food', exact: true }).click()
  await page.keyboard.press('Escape')
  const food = page.getByRole('row', { name: /^Food/ })
  // Jan 120 + Feb 45 + Apr 80 over 12 months (Nov 2025 – Oct 2026): an average of 20.42.
  await expect(food).toContainText('$20.42')
  await expect(page.getByRole('row', { name: /^Housing/ })).toHaveCount(0)
})
