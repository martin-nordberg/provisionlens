import { expect, type Page, test } from '@playwright/test'
import { sections } from '../../src/app/sections.ts'
import { installFsaMock } from './fsaMock.ts'

// P14.5 [FR-UI-28, D: OQ-UI-17]: on every page, with a sample household open, no table heading is blank (an icon
// column's heading has a label for screen readers), and no table uses a monospace font. Contrast in both themes is
// a11y.e2e.ts's. Screenshots of the three styles go to test-results.

const pages = [...sections.flatMap((s) => s.pages.map((p) => p.to)), '/goals/college']

async function openSample(page: Page) {
  await installFsaMock(page)
  await page.goto('/?e2e&poolSize=2')
  await page
    .getByRole('region', { name: 'Try a sample' })
    .getByLabel('Sample household')
    .selectOption({ label: 'Jordan and Casey: a young family' })
  await page.getByRole('region', { name: 'Try a sample' }).getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

const go = (page: Page, to: string) =>
  page.evaluate((hash) => {
    window.location.hash = hash
  }, to)

/** Blank headings and monospace cells in the page's tables. */
const tableProblems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = []
    for (const table of document.querySelectorAll('table')) {
      const name = table.getAttribute('aria-label') ?? table.querySelector('caption')?.textContent ?? 'a table'
      table.querySelectorAll('th').forEach((th, i) => {
        if (!th.textContent?.trim()) out.push(`${name}: heading ${i + 1} is blank`)
      })
      const mono = [...table.querySelectorAll('th, td')].find((c) => /mono/i.test(getComputedStyle(c).fontFamily))
      if (mono) out.push(`${name}: monospace (“${mono.textContent?.trim().slice(0, 20)}”)`)
    }
    return out
  })

test('every table: headings never blank, no monospace', async ({ page }) => {
  test.setTimeout(300_000)
  await openSample(page)
  await go(page, '/past/registers')
  const register = await page.locator('a[href*="/past/register/"]').first().getAttribute('href')
  expect(register).toBeTruthy()
  const problems: string[] = []
  for (const to of [...pages, register!.replace(/^#/, '')]) {
    await go(page, to)
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    await page.waitForTimeout(700)
    for (const p of await tableProblems(page)) problems.push(`${to}: ${p}`)
  }
  expect(problems).toEqual([])
})

test('the three table styles, for the record', async ({ page }) => {
  test.setTimeout(120_000)
  await openSample(page)
  await go(page, '/past/balance-sheet')
  await page.getByRole('table').first().screenshot({ path: 'test-results/table-report.png' })
  await go(page, '/building/debts')
  const compact = page.getByRole('table', { name: 'Payoff strategies' }).first()
  await expect(compact).toBeVisible({ timeout: 60_000 })
  await compact.screenshot({ path: 'test-results/table-compact.png' })
  await go(page, '/setup/investment-accounts')
  await page
    .getByRole('grid', { name: 'Accounts from the ledger' })
    .screenshot({ path: 'test-results/table-entry-grid.png' })
  await go(page, '/past/registers')
  await page.locator('a[href*="/past/register/"]').first().click()
  await page.getByRole('grid', { name: 'Register' }).screenshot({ path: 'test-results/table-entry-register.png' })
})
