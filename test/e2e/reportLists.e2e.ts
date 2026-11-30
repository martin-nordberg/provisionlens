import { expect, test } from '@playwright/test'
import { go, openReportLedger } from './reportSeed.ts'

// RPT-LED-10, RPT-LED-11, RPT-LED-12, RPT-LED-18, FR-RPT-7, FR-UI-34: transaction search saved as a view and
// reopened, the giving statement's split, the review queue and the vendor report, on the fixture ledger
// (test/fixtures/reports/reportLedger.ts), today being Nov 30, 2026.

test('a transaction search saved as a view reopens with its filters', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/transactions')
  await expect(page.getByTestId('transaction-row')).toHaveCount(20)
  await page.getByLabel('Vendor').selectOption({ label: 'Corner Grocer' })
  await expect(page.getByTestId('transaction-row')).toHaveCount(3)
  await page.getByLabel('From').fill('2026-01-01')
  await page.getByLabel('Words').fill('groceries')
  await page.getByLabel('Words').press('Enter')
  await page.getByLabel('At least').fill('100')
  await page.getByLabel('At least').press('Tab')
  await expect(page.getByTestId('transaction-row')).toHaveCount(1)
  await expect(page.getByTestId('transactions-total')).toHaveText('$120.00')

  await page.getByRole('button', { name: 'Save view…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Save view' })
  await dialog.getByLabel('Name').fill('Big grocery runs')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // Elsewhere, then back through the Past menu.
  await go(page, '#/past')
  await page.getByRole('button', { name: 'Past pages' }).click()
  await page.getByRole('menuitem', { name: 'Big grocery runs' }).click()
  await expect(page.getByLabel('Vendor')).toHaveValue(/vndr/)
  await expect(page.getByLabel('From')).toHaveValue('2026-01-01')
  await expect(page.getByLabel('Words')).toHaveValue('groceries')
  await expect(page.getByLabel('At least')).toHaveValue('100.00')
  await expect(page.getByTestId('transaction-row')).toHaveCount(1)

  // Needs review and not cleared narrow further.
  await go(page, '#/past/transactions')
  await page.getByLabel('Needs review').check()
  await expect(page.getByTestId('transaction-row')).toHaveCount(1)
  await page.getByLabel('Needs review').uncheck()
  await page.getByLabel('Cleared', { exact: true }).selectOption('uncleared')
  await expect(page.getByTestId('transaction-row')).toHaveCount(2)
})

test('the giving statement splits deductible and non-deductible giving', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/giving?period=2026&years=2')
  const deductible = page.getByTestId('deductible')
  await expect(deductible.getByRole('row', { name: /^Collapse First Church/ })).toContainText('$500.00')
  await expect(deductible.getByRole('row', { name: /^Collapse First Church/ })).toContainText('$300.00')
  await expect(page.getByTestId('not-deductible')).toContainText('No vendor')
  await expect(page.getByTestId('not-deductible-total')).toHaveText('$0.00') // 2025
  await expect(page.getByRole('row', { name: /^Total giving \$/ })).toContainText('$350.00')
})

test('the review queue, and its count on Home', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/review')
  await expect(page.getByTestId('review-flagged')).toHaveCount(1)
  await expect(page.getByTestId('review-uncleared')).toHaveCount(2) // Apr 2 groceries and Apr 10 property tax
  await expect(page.getByTestId('review-failed')).toContainText('The statement says $50.00; the register says $45.00.')
  await expect(page.getByTestId('review-stale')).toHaveCount(2)
  await go(page, '#/')
  await expect(page.getByTestId('review-count')).toHaveText('6')
})

test('the vendor report and one vendor’s history', async ({ page }) => {
  await openReportLedger(page)
  await go(page, '#/past/vendor-report?period=2026')
  const rows = page.getByTestId('vendor-row')
  await expect(rows.first()).toContainText('Bank of Home')
  await expect(rows.first()).toContainText('$800.00')
  await page.getByRole('button', { name: 'Corner Grocer' }).click()
  await expect(page.getByRole('heading', { name: 'Corner Grocer' })).toBeVisible()
  await expect(page.getByRole('row', { name: /^Apr 2026/ })).toContainText('$80.00')
  await page.getByRole('link', { name: 'Every transaction with Corner Grocer' }).click()
  await expect(page.getByTestId('transaction-row')).toHaveCount(3)
})
