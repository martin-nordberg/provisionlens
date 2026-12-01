import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock, setPickers } from './fsaMock.ts'
import { id, ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, plensMenu, store } from './plensHelpers.ts'

// P7.9 [FR-BUD-23, FR-BUD-25, FR-TAX-12]: the budget as the plan's year 1, and the estimated tax beside withholding.

const yaml = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 200',
)

test('the 2027 budget becomes the plan’s expenses; the editor shows the estimated tax', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page, { 'full.yaml': yaml })
  await page.goto('/?e2e&poolSize=2')
  await createFile(page, undefined)
  await seed(page)
  await setPickers(page, { open: 'full.yaml' })
  await plensMenu(page, 'Import household YAML into this file…')
  await page.getByRole('dialog', { name: 'Import full.yaml' }).getByRole('button', { name: 'Import' }).click()
  await expect(page.getByText(/Imported the plan from full\.yaml/)).toBeVisible()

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

  // Setup › Expenses: take them from the budget; groceries come in as Essentials, $10,800 a year.
  await openPage(page, 'Retiring Years', 'Setup')
  await page
    .getByRole('navigation', { name: 'Setup sections' })
    .getByRole('button', { name: /^Expenses/ })
    .click()
  await page.getByRole('switch', { name: 'Take expenses from the budget' }).click()
  const fromBudget = page.getByRole('region', { name: 'Expenses from the budget' })
  await expect(fromBudget).toContainText('From the 2027 budget')
  await expect(fromBudget.getByRole('row', { name: /Essentials/ })).toContainText('$10,800')
  await expect(fromBudget).toContainText('1 line the plan models itself')

  // The budget editor estimates the year's tax beside the withholding in the budget.
  await page.evaluate(() => {
    window.location.hash = '#/next-year?year=2027'
  })
  await expect(page.getByTestId('tax-summary')).toBeVisible()
  await page.locator('summary', { hasText: 'Estimated tax for 2027' }).click()
  await expect(page.getByTestId('tax-federal')).toContainText('$4,800.00')
  await expect(page.getByTestId('tax-payroll')).toContainText('$4,590.00')
})
