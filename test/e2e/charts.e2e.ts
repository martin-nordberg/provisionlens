import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan } from './plensHelpers.ts'

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 600',
)

async function openConsole(page: Page) {
  await installFsaMock(page)
  await openPlan(page, full, { params: 'poolSize=3', at: '/setup/family' })
  await openPage(page, 'Retiring Years', 'Console')
  await expect(page.getByTestId('recommendation')).toContainText('Claim at', { timeout: 30_000 })
}

test('claim curve, fan, income and tax charts render with table views', async ({ page }) => {
  await openConsole(page)
  const charts = page.getByRole('region', { name: 'Charts' })
  // The tabs' order, with the balance fan first and open.
  await expect(charts.getByRole('tab')).toHaveText([
    'Balance fan',
    'Net worth',
    'Income stack',
    'Taxes',
    'Claim-age curve',
  ])
  await expect(charts.getByRole('tab', { name: 'Balance fan' })).toHaveAttribute('aria-selected', 'true')
  await expect(charts.getByRole('figure', { name: /Total liquid savings/ })).toBeVisible({ timeout: 30_000 })
  await charts.getByRole('tab', { name: 'Claim-age curve' }).click()
  await expect(charts.getByTestId('claim-curve').locator('svg.recharts-surface').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/chart-claim.png' })
  await charts.getByRole('radio', { name: 'Table' }).click()
  await expect(charts.getByRole('table')).toContainText('Median')
  await charts.getByRole('radio', { name: 'Chart' }).click()

  for (const [tab, title] of [
    ['Balance fan', 'Total liquid savings'],
    ['Income stack', 'Where the money comes from'],
    ['Taxes', 'Taxes and IRMAA'],
  ] as const) {
    await charts.getByRole('tab', { name: tab }).click()
    await expect(charts.getByRole('figure', { name: new RegExp(title) })).toBeVisible({ timeout: 30_000 })
    await page.screenshot({ path: `test-results/chart-${tab.replace(/\W+/g, '-')}.png` })
  }
  await charts.getByRole('tab', { name: 'Balance fan' }).click()
  await charts.getByRole('radio', { name: 'By account' }).click()
  await expect(charts.getByRole('figure', { name: /Median balance by account/ })).toBeVisible()
  await page.screenshot({ path: 'test-results/chart-by-account.png' })
})

test('hovering a chart highlights the year in the detail strip', async ({ page }) => {
  await openConsole(page)
  const charts = page.getByRole('region', { name: 'Charts' })
  await charts.getByRole('tab', { name: 'Balance fan' }).click()
  const fig = charts.getByRole('figure', { name: /Total liquid savings/ })
  await expect(fig).toBeVisible({ timeout: 30_000 })
  // The chart re-renders as results arrive; wait until its surface has a box to hover.
  const surface = fig.locator('svg.recharts-surface')
  await expect.poll(async () => (await surface.boundingBox())?.width ?? 0, { timeout: 30_000 }).toBeGreaterThan(0)
  const box = (await surface.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5)
  await expect(page.getByRole('region', { name: 'Year-by-year' }).getByRole('heading')).toContainText(/— 20\d\d/)
})

test('layout menu hides a chart tab (saved in the browser)', async ({ page }) => {
  await openConsole(page)
  await page.getByRole('button', { name: 'Console layout' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Taxes' }).click()
  await page.keyboard.press('Escape')
  const charts = page.getByRole('region', { name: 'Charts' })
  await expect(charts.getByRole('tab', { name: 'Taxes' })).toHaveCount(0)
  // The layout is kept in the browser: it applies to the next file opened too.
  await openPlan(page, full, { params: 'poolSize=3' })
  await openPage(page, 'Retiring Years', 'Console')
  await expect(page.getByRole('region', { name: 'Charts' }).getByRole('tab', { name: 'Taxes' })).toHaveCount(0)
})

test('strip path selector: percentile paths, story line and fan overlay [FR-OUT-9]', async ({ page }) => {
  await openConsole(page)
  const story = page.getByTestId('path-story')
  await expect(story).toContainText('After-tax estate', { timeout: 60_000 })
  await expect(page.getByRole('region', { name: 'Year-by-year' }).getByRole('heading')).toContainText('Median path')
  const median = await story.textContent()
  const picker = page.getByRole('radiogroup', { name: 'Path by after-tax estate percentile' })
  await picker.getByRole('radio', { name: '10th' }).click()
  await expect(page.getByText('10th-percentile path').first()).toBeVisible()
  await expect(story).not.toHaveText(median!)
  const charts = page.getByRole('region', { name: 'Charts' })
  await charts.getByRole('tab', { name: 'Balance fan' }).click()
  await expect(charts.getByRole('figure', { name: /Total liquid savings/ })).toContainText('10th-percentile path')
  await page.screenshot({ path: 'test-results/path-selector.png' })
})
