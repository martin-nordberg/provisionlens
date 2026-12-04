import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan } from './plensHelpers.ts'

// P13 [D: OQ-UI-16, FR-UI-21, FR-BLD-5]: Building Years › Results and Retiring Years › Results each show their own
// phase; the hand-off year is in both, marked.

const working = readFileSync(new URL('../fixtures/working.yaml', import.meta.url), 'utf8')
const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8')

test('each Results page shows its own phase', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, working, { at: '/setup/family' })
  const grid = page.getByRole('grid', { name: 'Year-by-year results' })

  await openPage(page, 'Building Years', 'Results')
  await expect(grid.getByRole('row').nth(1)).toContainText('2027')
  await expect(grid.getByRole('row').last()).toContainText('2057')
  await expect(grid.getByRole('row').last()).toContainText('· retires')
  await expect(grid.getByRole('columnheader', { name: 'RMDs' })).toHaveCount(0)
  await expect(page.getByLabel('Claiming date')).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'Withdrawal schedule' })).toHaveCount(0)
  await expect(page.getByText(/Claiming at .*full retirement age until the Console has a recommendation/)).toBeVisible()

  await openPage(page, 'Retiring Years', 'Results')
  await expect(grid.getByRole('row').nth(1)).toContainText('2057')
  await expect(grid.getByRole('row').nth(1)).toContainText('· retires')
  await expect(grid.getByRole('columnheader', { name: 'RMDs' })).toBeAttached()
  await expect(page.getByLabel('Claiming date')).toBeVisible()
  await expect(page.getByTestId('path-summary')).toContainText('Taxes + IRMAA in retirement')
})

test('a plan without working years has no Building Years Console or results', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { at: '/setup/family' })
  await openPage(page, 'Building Years', 'Console')
  const note = page.getByTestId('no-working-years')
  await expect(note.getByRole('link', { name: 'Setup › Work' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Recommendation' })).toHaveCount(0)
  await note.getByRole('link', { name: 'Retiring Years › Console' }).click()
  await expect(page.getByRole('region', { name: 'Recommendation' })).toBeVisible()
  await openPage(page, 'Building Years', 'Results')
  await page.getByRole('link', { name: 'Retiring Years › Results' }).click()
  await expect(page.getByRole('grid', { name: 'Year-by-year results' })).toContainText('2027')
  await expect(page.getByTestId('path-summary')).toContainText('Lifetime taxes + IRMAA')
})

test('Building Years columns: saving and net worth, empty columns hidden, groups hidden from the Columns menu', async ({
  page,
}) => {
  await installFsaMock(page)
  await openPlan(page, working, { at: '/setup/family' })
  await openPage(page, 'Building Years', 'Results')
  const grid = page.getByRole('grid', { name: 'Year-by-year results' })
  for (const h of [
    'Wages, Sam',
    'Your contributions',
    'Employer contributions',
    'Total saved',
    'Savings rate',
    'Debt payments',
    'Interest paid',
    'Tax saved by pre-tax saving',
    'Retirement readiness',
    'Net worth',
  ])
    await expect(grid.getByRole('columnheader', { name: h, exact: true })).toBeAttached()
  // Nothing in these years: no goals or mortgage in this plan.
  await expect(grid.getByRole('columnheader', { name: 'Goal spending' })).toHaveCount(0)
  await expect(grid.getByRole('columnheader', { name: 'Mortgage owed' })).toHaveCount(0)
  await expect(grid.getByRole('columnheader', { name: 'Self-employment profit' })).toHaveCount(0)
  await expect(grid.getByRole('columnheader', { name: 'Earnings', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Columns' }).click()
  await expect(page.getByRole('menuitem', { name: 'Goal spending (none in these years)' })).toBeVisible()
  await page.getByRole('menuitemcheckbox', { name: 'Tax' }).click()
  await page.keyboard.press('Escape')
  await expect(grid.getByRole('columnheader', { name: 'Federal tax' })).toHaveCount(0)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const d = await download
  expect(d.suggestedFilename()).toBe('Base-working-years-real.csv')
  const header = readFileSync((await d.path())!, 'utf8').split('\n')[0]!
  expect(header).toContain('Total saved')
  expect(header).not.toContain('Federal tax')
  expect(header).not.toContain('Goal spending')

  // A breakdown from the row: net worth is liquid savings and home, less debts.
  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Tax' }).click()
  await page.keyboard.press('Escape')
  await grid.getByRole('row').nth(1).getByRole('gridcell').last().click()
  await expect(page.getByRole('dialog')).toContainText('Total liquid')
})

test('Building Years tiles and the Limits used tab', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, working, { at: '/setup/family' })
  await openPage(page, 'Building Years', 'Results')
  const tiles = page.getByTestId('working-summary')
  await expect(tiles).toContainText('Savings rate (first year · working years)')
  await expect(tiles).toContainText(/from employers/)
  await expect(tiles).toContainText('Debt-free2027')
  await expect(tiles).toContainText('Net worth at retirement')
  await expect(page.getByTestId('path-summary')).toHaveCount(0)

  await page.getByRole('radio', { name: 'Limits used' }).click()
  const grid = page.getByRole('grid', { name: 'Year-by-year results' })
  await expect(grid.getByRole('columnheader', { name: 'Sam: 401(k) deferrals', exact: true })).toBeAttached()
  await expect(grid.getByRole('columnheader', { name: 'Sam: 401(k) deferrals, share of limit' })).toBeAttached()
  await expect(page.getByRole('button', { name: 'Columns' })).toHaveCount(0)
  await expect(grid.getByRole('row').nth(1)).toContainText('%')
})
