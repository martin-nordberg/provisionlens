import { expect, test } from '@playwright/test'
import { sections } from '../../src/app/sections.ts'
import { installFsaMock } from './fsaMock.ts'

// P10.5 [FR-HLP-8, FR-HLP-10, FR-HLP-11, NFR-TEST-18]: every page has a help link (the help button, and F1) that opens
// that page's help in the side panel; help is searchable; glossary terms show their definitions; explain-a-number
// covers budget totals and goal reserves [FR-UI-36].

const pages = sections.flatMap((s) => s.pages.map((p) => ({ to: p.to, label: p.label })))

test('every page’s help link resolves to its help', async ({ page }) => {
  test.setTimeout(180_000)
  await installFsaMock(page)
  await page.goto('./?e2e')
  // A sample, so pages show their content rather than their empty states.
  await page.getByRole('region', { name: 'Try a sample' }).getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
  const panel = page.getByTestId('help-panel')
  for (const p of pages) {
    await page.evaluate((to) => {
      window.location.hash = to
    }, p.to)
    await page.getByRole('button', { name: 'Help for this page' }).click()
    await expect(panel, p.to).toBeVisible()
    await expect(panel.getByTestId('help-missing'), p.to).toHaveCount(0)
    await expect(panel.getByRole('heading', { level: 1 }), p.to).toBeVisible()
    await page.getByRole('button', { name: 'Close help' }).click()
  }
})

test('F1 opens the page’s help; search; glossary terms; Help pages', async ({ page }) => {
  await page.goto('./#/past/balance-sheet')
  await page.keyboard.press('F1')
  const panel = page.getByTestId('help-panel')
  await expect(panel.getByRole('heading', { name: 'Balance Sheet', level: 1 })).toBeVisible()
  await panel.getByLabel('Search help').fill('recovery key')
  await panel.getByRole('button', { name: 'Back up and restore' }).click()
  await expect(panel.getByRole('heading', { name: 'Back up and restore', level: 1 })).toBeVisible()
  // A glossary term: its definition on hover, a link to the glossary.
  await panel.getByLabel('Search help').fill('double-entry')
  await panel.getByRole('button', { name: 'Double-entry for everyone' }).click()
  const term = panel.locator('[data-term="double-entry"]').first()
  await term.hover()
  await expect(page.getByRole('tooltip')).toContainText('Every transaction moves money', { timeout: 10_000 })
  await term.click()
  await expect(page.getByRole('heading', { name: 'Glossary', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Close help' }).click()
  await page.goto('./#/help')
  await expect(page.getByRole('region', { name: 'Stewardship' })).toBeVisible()
  await page.getByLabel('Search help').fill('rent vs buy')
  await expect(page.getByRole('list', { name: 'Help search results' })).toContainText('Rent vs. buy')
})

test('explain a budget total and a goal’s reserve [FR-UI-36]', async ({ page }) => {
  test.setTimeout(90_000)
  await installFsaMock(page)
  await page.goto('./?e2e')
  await page.getByRole('region', { name: 'Try a sample' }).getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => {
    window.location.hash = '/next-year'
  })
  await page.getByText('By category').click()
  await page
    .getByRole('table', { name: 'Budget by category' })
    .getByRole('row', { name: /^Groceries/ })
    .getByTitle('Explain this total')
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('12 times in the year')
  await page.keyboard.press('Escape')

  await page.evaluate(() => {
    window.location.hash = '/goals'
  })
  await page
    .getByRole('region', { name: 'Goal timeline' })
    .getByRole('link', { name: 'Mia’s college', exact: true })
    .click()
  await page.getByRole('button', { name: /^Explain the reserve at/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Saved toward it')
})
