import { expect, test } from '@playwright/test'
import { go, openReportLedger } from './reportSeed.ts'

// RPT-LED-17, RPT-LED-19: investment change, and the money-flow Sankey whose flows in and out add up to the income
// statement's totals, on the fixture ledger (test/fixtures/reports/reportLedger.ts).

test('investment change splits contributions, withdrawals and market change', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/investments?period=2026')
  const brokerage = page.getByTestId('investment-row').filter({ hasText: 'Brokerage' })
  // $1,000 put in; the $15 dividend and the $25 gain are its own return (FR-LED-9).
  await expect(brokerage).toContainText('$1,000.00')
  await expect(brokerage).toContainText('+$40.00')
  await expect(brokerage).toContainText('$1,040.00')
  await expect(page.getByTestId('investment-total')).toContainText('+$5,040.00')
  // 2025: the house's opening balance is its own column, not market change.
  await page.getByRole('button', { name: 'Previous period' }).click()
  await expect(page.getByRole('columnheader', { name: 'Opening balances' })).toBeVisible()
  await expect(page.getByTestId('investment-row').filter({ hasText: 'House' })).toContainText('$300,000.00')
})

test('money flow: what comes in equals what goes out, and matches the income statement', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/money-flow?period=2026')
  await expect(page.getByTestId('flow-in')).toContainText('$8,415.00')
  await expect(page.getByTestId('flow-out')).toContainText('$8,415.00')
  await expect(page.getByRole('table', { name: 'Out of income' }).getByRole('row', { name: /^Saved/ })).toContainText(
    '$4,145.00',
  )
  await expect(page.locator('.recharts-sankey-nodes rect')).toHaveCount(9)
  // A group drills to its transactions.
  await page.getByRole('table', { name: 'Out of income' }).getByRole('link', { name: '$2,800.00' }).click()
  await expect(page.getByTestId('transactions-total')).toHaveText('$2,800.00')
})
