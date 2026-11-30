import { expect, test } from '@playwright/test'
import { go, openReportLedger } from './reportSeed.ts'

// RPT-LED-13 to RPT-LED-16: tax summary, cash flow, savings rate and debt on the fixture ledger
// (test/fixtures/reports/reportLedger.ts), today being Nov 30, 2026. Values are worked out in
// test/ledger/reports/finance.test.ts.

test('tax summary, cash flow, savings rate and debt', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/tax-summary?period=2026')
  await expect(page.getByRole('row', { name: /^Collapse Wages/ })).toContainText('$8,000.00')
  await expect(page.getByRole('row', { name: /^Collapse HSA contributions/ })).toContainText('$200.00')
  await expect(page.getByTestId('tax-deductions-total')).toHaveText('$2,575.00')
  // Mortgage interest drills to its transactions.
  await page
    .getByRole('row', { name: /^Collapse Mortgage interest/ })
    .getByRole('link', { name: '$800.00' })
    .click()
  await expect(page.getByTestId('transactions-total')).toHaveText('$800.00')

  await go(page, '#/past/cash-flow?period=2026')
  await expect(page.getByTestId('cash-flow-net')).toContainText('$4,145.00')
  await expect(page.getByTestId('cash-flow-investments')).toContainText('$2,340.00')
  await expect(page.getByTestId('cash-flow-cards')).toContainText('−$45.00')
  await expect(page.getByTestId('cash-flow-went')).toContainText('$4,145.00')
  await expect(page.getByTestId('cash-flow-transfers')).toContainText('$1,200.00')

  await go(page, '#/past/savings-rate?period=2026')
  const year = page.getByTestId('savings-year')
  await expect(year).toContainText('$8,415.00')
  await expect(year).toContainText('49.3%')
  await expect(year).toContainText('60.8%')

  await go(page, '#/past/debt')
  const rows = page.getByTestId('debt-row')
  await expect(rows.first()).toContainText('Loans : Mortgage')
  await expect(rows.first()).toContainText('$199,000.00')
  await expect(rows.first()).toContainText('0.5%')
  await expect(rows.nth(1)).toContainText('62.5%')
})
