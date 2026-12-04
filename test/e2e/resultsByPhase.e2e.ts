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

test('a plan without working years has no Building Years results', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { at: '/setup/family' })
  await openPage(page, 'Building Years', 'Results')
  await page.getByRole('link', { name: 'Retiring Years › Results' }).click()
  await expect(page.getByRole('grid', { name: 'Year-by-year results' })).toContainText('2027')
  await expect(page.getByTestId('path-summary')).toContainText('Lifetime taxes + IRMAA')
})
