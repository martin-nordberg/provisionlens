import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openFile, openPlan, plensMenu, storedPlan } from './plensHelpers.ts'

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8')

async function resultsText(page: Page) {
  await openPage(page, 'Retiring Years', 'Results')
  const grid = page.getByRole('grid', { name: 'Year-by-year results' })
  await expect(grid).toContainText('2027')
  return grid.textContent()
}

// M1 end-to-end [NFR-TEST-4]: open, edit, save, reopen, and the results recompute identically.
test('edit, save and reopen reproduces the results', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { params: 'autosaveMs=300', at: '/retiring/setup' })
  await page
    .getByRole('navigation', { name: 'Setup sections' })
    .getByRole('button', { name: /^Expenses/ })
    .click()
  await page.getByLabel('Survivor spending fraction').fill('70%')
  await page.getByLabel('Survivor spending fraction').press('Enter')
  const before = await resultsText(page)
  await expect
    .poll(
      async () =>
        ((await storedPlan(page)) as { scenarios: { expenses: { survivorFraction: number } }[] } | null)?.scenarios[0]
          ?.expenses.survivorFraction,
    )
    .toBe(0.7)
  await page.keyboard.press('Control+s')
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted')

  await plensMenu(page, 'Close file')
  await openFile(page)
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted')
  expect(await resultsText(page)).toBe(before)
})
