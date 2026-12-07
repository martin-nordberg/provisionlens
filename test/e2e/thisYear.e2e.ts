import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { id, ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, store } from './plensHelpers.ts'

// P7.6 [FR-BUD-15 to FR-BUD-18, RPT-BUD-1, RPT-BUD-2, RPT-BUD-5]: this year's budget against actuals in January, an
// unbudgeted account, the original version kept on activation, and the year-end forecast.

const year = new Date().getFullYear()

test('budget vs. actual, unbudgeted accounts and the forecast for this year', async ({ page }) => {
  await installFsaMock(page, {})
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await seed(page)
  const c = (entity: string, method: string, input: object) => store(page, 'command', entity, method, input)
  await c('transactions', 'createTransaction', {
    id: id('trxn', 'paycheck'),
    postDate: `${year}-01-01`,
    description: 'Paycheck',
    entries: [
      { acctId: ids.checking, debit: 300000 },
      { acctId: ids.salary, credit: 400000 },
      { acctId: ids.federal, debit: 100000 },
    ],
  })
  await c('transactions', 'createTransaction', {
    id: id('trxn', 'groceries'),
    postDate: `${year}-01-05`,
    vndrId: ids.grocer,
    entries: [
      { acctId: ids.groceries, debit: 5000 },
      { acctId: ids.checking, credit: 5000 },
    ],
  })
  const bdgtId = id('bdgt', 'thisyear')
  const monthly = (amount: number, day: string) => ({
    kind: 'recurring',
    amount,
    frequency: { unit: 'month', every: 1 },
    anchor: `${year}-01-${day}`,
  })
  await c('budgets', 'createBudget', { id: bdgtId, year })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'salary'),
    bdgtId,
    acctId: ids.salary,
    pattern: monthly(400000, '01'),
  })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'groceries'),
    bdgtId,
    acctId: ids.groceries,
    pattern: monthly(60000, '05'),
  })

  await openPage(page, 'This Year', 'Budget vs. actual')
  await page.getByRole('button', { name: 'Make it active' }).click()
  await expect(page.getByRole('button', { name: 'Make it active' })).toBeHidden()
  await page.getByLabel('Period').selectOption('01')
  const table = page.getByRole('region', { name: 'Budget vs. actual table' })
  // January: income $4,000 against $4,000; spending $600 budgeted, $1,050 actual (groceries $50, federal $1,000).
  await expect(page.getByTestId('bva-total-income')).toContainText('$4,000.00$4,000.00$0.00')
  await expect(page.getByTestId('bva-total-expense')).toContainText('$600.00$1,050.00+$450.00+75%')
  await expect(table.getByRole('row', { name: /^Groceries/ }).first()).toContainText('−$550.00')
  await expect(page.getByTestId('unbudgeted-row')).toContainText('Federal$1,000.00')
  // The original version was kept on activation.
  await expect(page.getByLabel('Compare with').locator('option')).toHaveText(['Current budget', 'Original budget'])

  await openPage(page, 'This Year', 'Year-end forecast')
  const rows = page.getByTestId('forecast-row')
  await expect(rows.filter({ hasText: 'Federal · unbudgeted' })).toContainText('$0.00$1,000.00$0.00$1,000.00')
  await expect(rows.filter({ hasText: 'Groceries' })).toContainText('$7,200.00$50.00')
})

const dollars = (n: number) => `$${n.toLocaleString('en-US')}.00`

test('cash flow flags a month below the floor; sinking funds track an earmark', async ({ page }) => {
  await installFsaMock(page, {})
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await seed(page)
  const c = (entity: string, method: string, input: object) => store(page, 'command', entity, method, input)
  await c('accounts', 'patchAccount', { id: ids.checking, role: 'checking' })
  await c('transactions', 'createTransaction', {
    id: id('trxn', 'paycheck'),
    postDate: `${year}-01-01`,
    description: 'Paycheck',
    entries: [
      { acctId: ids.checking, debit: 300000 },
      { acctId: ids.salary, credit: 400000 },
      { acctId: ids.federal, debit: 100000 },
    ],
  })
  const bdgtId = id('bdgt', 'thisyear')
  await c('budgets', 'createBudget', { id: bdgtId, year, status: 'active' })
  const monthly = (amount: number, day: string) => ({
    kind: 'recurring',
    amount,
    frequency: { unit: 'month', every: 1 },
    anchor: `${year}-01-${day}`,
  })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'salary'),
    bdgtId,
    acctId: ids.salary,
    pattern: monthly(400000, '01'),
  })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'groceries'),
    bdgtId,
    acctId: ids.groceries,
    pattern: monthly(60000, '05'),
  })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'federal'),
    bdgtId,
    acctId: ids.federal,
    description: 'Taxes due',
    pattern: { kind: 'irregular', annual: 1200000 },
    earmark: true,
  })

  // $3,000 in checking today; with a $3,100 floor this month ends below it, and later months, with paychecks, don't.
  await openPage(page, 'This Year', 'Cash flow')
  await expect(page.getByRole('checkbox', { name: 'Checking' })).toBeChecked()
  await page.getByLabel('Floor').fill('3100')
  await page.getByLabel('Floor').press('Enter')
  const thisMonth = new Date().toLocaleString('en-US', { month: 'short' })
  await expect(page.getByTestId('cash-low')).toHaveText(`Projected below the floor in ${thisMonth}.`)
  await expect(page.getByTestId('cash-month').first()).toContainText('Below the floor')
  await page.getByLabel('Floor').fill('0')
  await page.getByLabel('Floor').press('Enter')
  await expect(page.getByText('Every month stays above the floor.')).toBeVisible()

  // The earmark: $1,000 set aside each month through this one, $1,000 spent in January.
  await openPage(page, 'This Year', 'Sinking funds')
  const months = new Date().getMonth() + 1
  await expect(page.getByTestId('sinking-row')).toContainText(
    `$12,000.00$1,000.00$11,000.00${dollars(months * 1000)}${dollars((months - 1) * 1000)}`,
  )
  // Earmarked irregular lines roll over by default.
  await expect(page.getByTestId('rollover-row')).toContainText('Taxes due')
})
