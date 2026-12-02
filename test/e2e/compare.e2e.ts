import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan } from './plensHelpers.ts'

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 300',
)

test('compare two scenarios', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { params: 'poolSize=3', at: '/retiring/setup' })
  await page.getByRole('button', { name: 'Base case actions' }).click()
  await page.getByRole('menuitem', { name: 'Clone' }).click()
  await openPage(page, 'Retiring Years', 'Compare')
  await page.getByRole('button', { name: 'Compare scenarios' }).click()
  const table = page.getByTestId('compare-table')
  await expect(table).toContainText('Base case (copy)', { timeout: 120_000 })
  await expect(table).toContainText('Recommended claim age')
  await page.screenshot({ path: 'test-results/compare.png' })
})
