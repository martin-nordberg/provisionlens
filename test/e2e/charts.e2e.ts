import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan } from './plensHelpers.ts'

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 600',
)

// The Console's results (600 paths on three workers) take seconds alone and much longer while the full suite runs
// alongside: waits on results use SLOW, and each test has room for several of them.
const SLOW = 120_000
test.describe.configure({ timeout: 300_000 })

async function openConsole(page: Page) {
  await installFsaMock(page)
  await openPlan(page, full, { params: 'poolSize=3', at: '/setup/family' })
  await openPage(page, 'Retiring Years', 'Console')
  await expect(page.getByTestId('recommendation')).toContainText('Claim at', { timeout: SLOW })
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
  await expect(charts.getByRole('figure', { name: /Total liquid savings/ })).toBeVisible({ timeout: SLOW })
  await charts.getByRole('tab', { name: 'Claim-age curve' }).click()
  await expect(charts.getByTestId('claim-curve').locator('svg.recharts-surface').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/chart-claim.png' })
  await charts.getByRole('radio', { name: 'Table' }).click()
  await expect(charts.getByRole('table')).toContainText('Median', { timeout: SLOW })
  await charts.getByRole('radio', { name: 'Chart' }).click()

  for (const [tab, title] of [
    ['Balance fan', 'Total liquid savings'],
    ['Income stack', 'Where the money comes from'],
    ['Taxes', 'Taxes and IRMAA'],
  ] as const) {
    await charts.getByRole('tab', { name: tab }).click()
    await expect(charts.getByRole('figure', { name: new RegExp(title) })).toBeVisible({ timeout: SLOW })
    await page.screenshot({ path: `test-results/chart-${tab.replace(/\W+/g, '-')}.png` })
  }
  await charts.getByRole('tab', { name: 'Balance fan' }).click()
  await charts.getByRole('radio', { name: 'By account' }).click()
  await expect(charts.getByRole('figure', { name: /Median balance by account/ })).toBeVisible({ timeout: SLOW })
  await page.screenshot({ path: 'test-results/chart-by-account.png' })
})

test('hovering a chart highlights the year in the detail strip', async ({ page }) => {
  await openConsole(page)
  const charts = page.getByRole('region', { name: 'Charts' })
  await charts.getByRole('tab', { name: 'Balance fan' }).click()
  const fig = charts.getByRole('figure', { name: /Total liquid savings/ })
  await expect(fig).toBeVisible({ timeout: SLOW })
  // The chart re-renders as results arrive, and its surface can be replaced between finding it and hovering: hover
  // again until the strip follows.
  const surface = fig.locator('svg.recharts-surface')
  const heading = page.getByRole('region', { name: 'Year-by-year' }).getByRole('heading')
  await expect(async () => {
    const box = await surface.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThan(0)
    await page.mouse.move(box!.x + box!.width * 0.3, box!.y + box!.height * 0.5)
    await expect(heading).toContainText(/— 20\d\d/, { timeout: 2_000 })
  }).toPass({ timeout: SLOW })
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
  await expect(story).toContainText('After-tax estate', { timeout: SLOW })
  // The strip shows the deterministic path until the simulated paths arrive.
  await expect(page.getByRole('region', { name: 'Year-by-year' }).getByRole('heading')).toContainText('Median path', {
    timeout: SLOW,
  })
  const median = await story.textContent()
  const picker = page.getByRole('radiogroup', { name: 'Path by after-tax estate percentile' })
  await picker.getByRole('radio', { name: '10th' }).click()
  await expect(page.getByText('10th-percentile path').first()).toBeVisible({ timeout: SLOW })
  await expect(story).not.toHaveText(median!, { timeout: SLOW })
  const charts = page.getByRole('region', { name: 'Charts' })
  await charts.getByRole('tab', { name: 'Balance fan' }).click()
  await expect(charts.getByRole('figure', { name: /Total liquid savings/ })).toContainText('10th-percentile path', {
    timeout: SLOW,
  })
  await page.screenshot({ path: 'test-results/path-selector.png' })
})
