import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { SETUP_ITEMS } from '../../src/app/pages/setup/setupItems.ts'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan } from './plensHelpers.ts'

// Every data-input label and editable grid column heading has a (shadcn) tooltip.
const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 400',
)

/** Text of labels and column headings in `root` that have no tooltip trigger. */
const untipped = (page: Page, root: string) =>
  page.locator(root).evaluate((el) => {
    const has = (e: Element) =>
      e.getAttribute('data-slot') === 'tooltip-trigger' || !!e.querySelector('[data-slot="tooltip-trigger"]')
    const labels = [...el.querySelectorAll('label')].filter((l) => !has(l))
    // An icon-only column (row actions) has a label for screen readers only, and no tooltip [D: OQ-UI-17].
    const iconOnly = (h: Element) => h.children.length === 1 && h.firstElementChild!.classList.contains('sr-only')
    const heads = [...el.querySelectorAll('[role="grid"] th')].filter(
      (h) => h.textContent?.trim() && !has(h) && !iconOnly(h),
    )
    return [...labels, ...heads].map((e) => e.textContent?.trim())
  })

test('every setup input label and column heading has a tooltip', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { at: '/setup/family' })
  const nav = page.getByRole('navigation', { name: 'Setup sections' })
  await expect(nav).toBeVisible()
  const planItems = SETUP_ITEMS.filter((i) => i.needs === 'plan')
  expect(planItems.length).toBe(14) // Work and pay took in Projected earnings (P15.7)
  const missing: string[] = []
  for (const item of planItems) {
    await nav.getByRole('link', { name: new RegExp(`^${item.label}( \\(incomplete\\))?$`) }).click()
    await expect(page.getByRole('heading', { name: item.label, level: 2 })).toBeVisible()
    for (const t of await untipped(page, 'main')) missing.push(`${item.label}: ${t}`)
  }
  expect(missing).toEqual([])

  // Hovering a label shows its tip; so does a column heading.
  await nav.getByRole('link', { name: 'Home' }).click()
  await page.getByText('Value today', { exact: true }).hover()
  await expect(page.getByRole('tooltip')).toContainText('market value', { timeout: 10_000 })
  await page.screenshot({ path: 'test-results/tip-home.png' })
  await nav.getByRole('link', { name: 'Accounts in the plan' }).click()
  await page.getByRole('grid', { name: 'Planned accounts' }).getByText('Return preset', { exact: true }).hover()
  await expect(page.getByRole('tooltip')).toContainText('Moderate 6% / 11%', { timeout: 10_000 })
  await page.screenshot({ path: 'test-results/tip-grid.png' })
})

test('every Console lever has a tooltip', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Retiring Years', 'Console')
  const rail = page.getByRole('complementary', { name: 'Levers' })
  await expect(rail.locator('[data-lever]').first()).toBeVisible()
  const bare = await rail
    .locator('[data-lever]')
    .evaluateAll((els) =>
      els.filter((e) => !e.querySelector('[data-slot="tooltip-trigger"]')).map((e) => e.getAttribute('data-lever')),
    )
  expect(bare).toEqual([])
  // Hold still on a settled page: the tip appears after 5 seconds.
  await expect(page.getByRole('region', { name: 'Year-by-year' }).getByRole('heading')).toContainText('Median path', {
    timeout: 60_000,
  })
  await rail.getByText('Volatility multiplier', { exact: true }).hover()
  await expect(page.getByRole('tooltip')).toContainText('1.5 makes market swings 50% larger', { timeout: 10_000 })
})
