import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { id, ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, store } from './plensHelpers.ts'

// P7.8 [RPT-BUD-4, RPT-BUD-6, RPT-BUD-7, RPT-BUD-9, RPT-BUD-10, FR-BUD-22]: each budget report's table and totals.

const year = new Date().getFullYear()

test('the budget reports: spending pace, giving, upcoming, summary, draft vs. last year', async ({ page }) => {
  await installFsaMock(page, {})
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await seed(page)
  const c = (entity: string, method: string, input: object) => store(page, 'command', entity, method, input)
  const church = id('acct', 'church')
  await c('accounts', 'createAccount', {
    id: church,
    parentCtgId: id('actg', 'food'),
    acctType: 'EXPENSE',
    name: 'Church',
    role: 'charitable-giving',
  })
  await c('accounts', 'patchAccount', { id: ids.salary, role: 'wages' })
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
    description: 'Groceries',
    entries: [
      { acctId: ids.groceries, debit: 5000 },
      { acctId: ids.checking, credit: 5000 },
    ],
  })
  await c('transactions', 'createTransaction', {
    id: id('trxn', 'offering'),
    postDate: `${year}-01-07`,
    description: 'Offering',
    entries: [
      { acctId: church, debit: 30000 },
      { acctId: ids.checking, credit: 30000 },
    ],
  })
  const monthly = (amount: number, day: string, y = year) => ({
    kind: 'recurring',
    amount,
    frequency: { unit: 'month', every: 1 },
    anchor: `${y}-01-${day}`,
  })
  for (const [key, y, status] of [
    ['thisyear', year, 'active'],
    ['nextyear', year + 1, 'draft'],
  ] as const) {
    const bdgtId = id('bdgt', key)
    await c('budgets', 'createBudget', { id: bdgtId, year: y, status })
    await c('budgetLines', 'createBudgetLine', {
      id: id('bdln', `${key}salary`),
      bdgtId,
      acctId: ids.salary,
      description: 'Pay',
      pattern: monthly(400000, '01', y),
    })
    await c('budgetLines', 'createBudgetLine', {
      id: id('bdln', `${key}groceries`),
      bdgtId,
      acctId: ids.groceries,
      pattern: monthly(60000, '05', y),
    })
    await c('budgetLines', 'createBudgetLine', {
      id: id('bdln', `${key}giving`),
      bdgtId,
      acctId: church,
      pattern: { kind: 'percentage', rate: 0.1, base: 'gross-income' },
    })
  }

  // Spending pace: January's budget is groceries $600 and giving at 10% of the $4,000 actually earned; spent $50 on
  // groceries, $1,000 federal tax and $300 giving.
  await openPage(page, 'This Year', 'Spending pace')
  await expect(page.getByTestId('pace-row').first()).toContainText('Jan$1,000.00$1,350.00')

  // Giving: January's target is $400 (10% of actual income); $300 given.
  await openPage(page, 'This Year', 'Giving vs. target')
  await expect(page.getByTestId('giving-row').first()).toContainText('Jan$400.00$300.00')
  await expect(page.getByTestId('giving-by-year')).toContainText(`${year}`)

  // Upcoming: within eight weeks there's always a payday (the 1st), from next year's budget if the weeks cross it.
  await openPage(page, 'This Year', 'Upcoming')
  await page.getByLabel('Over').selectOption('56')
  await expect(page.getByTestId('upcoming-row').filter({ hasText: 'Salary · Pay' }).first()).toContainText('$4,000.00')

  // Budget summary for next year: $4,000 in and $600 out a month, plus 10% giving: $3,000 left over a month.
  await openPage(page, 'Next Year', 'Budget summary')
  await expect(page.getByTestId('summary-total-income')).toContainText('$48,000')
  await expect(page.getByTestId('summary-net')).toContainText('$36,000')

  // Draft vs. last year: the draft's income against this year's forecast and last year's (empty) actuals.
  await openPage(page, 'Next Year', 'Draft vs. last year')
  await expect(page.getByTestId('compare-total-income')).toContainText('$48,000.00')
  await expect(page.getByTestId('compare-total-income')).toContainText('$0.00')
})
