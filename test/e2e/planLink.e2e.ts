import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { id, ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { openPlan, store } from './plensHelpers.ts'

// P7.9 [FR-BUD-23, FR-BUD-25, FR-TAX-12]: the budget as the plan's year 1, and the estimated tax beside withholding.

const yaml = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 200',
)

test('the 2027 budget is the plan’s spending; the editor shows the estimated tax', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await openPlan(page, yaml, { params: 'poolSize=2' })
  await seed(page)

  const c = (entity: string, method: string, input: object) => store(page, 'command', entity, method, input)
  await c('accounts', 'patchAccount', { id: ids.salary, role: 'wages' })
  await c('accounts', 'patchAccount', { id: ids.federal, role: 'federal-income-tax' })
  await c('accounts', 'patchAccount', { id: ids.groceries, role: 'essential-living' })
  const bdgtId = id('bdgt', 'plan2027')
  const monthly = (amount: number) => ({
    kind: 'recurring',
    amount,
    frequency: { unit: 'month', every: 1 },
    anchor: '2027-01-01',
  })
  await c('budgets', 'createBudget', { id: bdgtId, year: 2027 })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'pay'),
    bdgtId,
    acctId: ids.salary,
    pattern: monthly(500000),
  })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'fed'),
    bdgtId,
    acctId: ids.federal,
    pattern: monthly(40000),
  })
  await c('budgetLines', 'createBudgetLine', {
    id: id('bdln', 'food'),
    bdgtId,
    acctId: ids.groceries,
    description: 'Food',
    pattern: monthly(90000),
  })

  // Setup › Spending is the budget's (P15.10): groceries come in as Needs, $10,800 a year; the federal tax line is the
  // plan's own model.
  await openPage(page, 'Setup', 'Spending')
  const needs = page.getByTestId('spending-groups').locator('[data-group="essential"]')
  // The fixture's entered Living is this scenario's own Needs since P15.10; Use the ledger's takes the budget's.
  await expect(needs).toContainText('Overridden in this scenario.')
  await needs.getByRole('button', { name: 'Use the ledger’s' }).click()
  await expect(needs.locator('output')).toHaveText('$10,800')
  await expect(needs).toContainText('from the 2027 budget')
  await expect(page.getByTestId('spending-excluded')).toContainText('the plan computes income and payroll taxes itself')
  // A new spending change shows on the timeline.
  await page.getByRole('button', { name: 'Add row' }).first().click()
  await page.getByRole('grid', { name: 'Spending changes' }).focus()
  await page.keyboard.type('Smaller household')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('spending-timeline')).toContainText('Smaller household (Needs, +$0 a year)')

  // The budget editor estimates the year's tax beside the withholding in the budget.
  await page.evaluate(() => {
    window.location.hash = '#/next-year?year=2027'
  })
  await expect(page.getByTestId('tax-summary')).toBeVisible()
  await page.locator('summary', { hasText: 'Estimated tax for 2027' }).click()
  await expect(page.getByTestId('tax-federal')).toContainText('$4,800.00')
  await expect(page.getByTestId('tax-payroll')).toContainText('$4,590.00')
})
