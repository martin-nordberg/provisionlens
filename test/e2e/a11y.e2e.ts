import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { sections } from '../../src/app/sections.ts'
import { installFsaMock } from './fsaMock.ts'

// P11.2 [NFR-UI-3, NFR-TEST-18, D: OQ-UI-10]: automated accessibility checks (axe, WCAG 2.1 A and AA) pass on every
// page in both themes, with a sample household open so pages show their content.

const pages = [...sections.flatMap((s) => s.pages.map((p) => p.to)), '/goals/college', '/onboarding', '/help/glossary']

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

/**
 * The Console dims its results while it computes, a preview and then the full run with a pause between them; check
 * a page once it has been quiet for a second.
 */
async function settled(page: Page) {
  const busy = async () =>
    (await page.locator('[aria-busy="true"]').count()) + (await page.getByText(/^(Preview|Full run) \d+%$/).count())
  await expect
    .poll(
      async () => {
        if ((await busy()) > 0) return false
        await page.waitForTimeout(1000)
        return (await busy()) === 0
      },
      { timeout: 120_000 },
    )
    .toBe(true)
}

for (const scheme of ['light', 'dark'] as const) {
  test(`axe passes on every page (${scheme} theme)`, async ({ page }) => {
    test.setTimeout(600_000)
    await page.emulateMedia({ colorScheme: scheme })
    await openSample(page)
    const problems: string[] = []
    for (const to of pages) {
      await page.evaluate((hash) => {
        window.location.hash = hash
      }, to)
      await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
      await settled(page)
      // Let charts and queries settle, with the pointer off the page (no hover states or chart tooltips).
      await page.mouse.move(0, 0)
      await page.waitForTimeout(400)
      const r = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .exclude('.recharts-wrapper svg')
        .analyze()
      for (const v of r.violations)
        problems.push(
          `${to} [${scheme}] ${v.id} (${v.nodes.length}): ${v.nodes
            .slice(0, 2)
            .map((n) => n.target.join(' '))
            .join(' | ')}`,
        )
    }
    expect(problems).toEqual([])
  })
}

test('every control on every page can take keyboard focus', async ({ page }) => {
  test.setTimeout(300_000)
  await openSample(page)
  const unreachable: string[] = []
  for (const to of pages) {
    await page.evaluate((hash) => {
      window.location.hash = hash
    }, to)
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    await page.waitForTimeout(200)
    const bad = await page.evaluate(() => {
      const sel =
        'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"]'
      return [...document.querySelectorAll<HTMLElement>(sel)]
        .filter((el) => {
          const r = el.getBoundingClientRect()
          if (r.width === 0 || r.height === 0) return false
          if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return false
          // Radio groups and toolbars use a roving tab stop: one member is in the tab order and arrows move between.
          if (el.closest('[role="radiogroup"], [role="toolbar"], [role="tablist"], [role="menu"]')) return false
          // A mouse shortcut kept out of the tab order names the keys that do the same (a date field's calendar).
          if (el.hasAttribute('aria-keyshortcuts')) return false
          return el.tabIndex < 0
        })
        .map(
          (el) =>
            `${el.tagName.toLowerCase()} “${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}”`,
        )
    })
    for (const b of bad) unreachable.push(`${to}: ${b}`)
  }
  expect(unreachable).toEqual([])
})

test('the main workflows by keyboard alone', async ({ page }) => {
  test.setTimeout(120_000)
  await openSample(page)
  // Sections: Tab to the section tabs and open one with Enter.
  const goalsTab = page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Goals', exact: true })
  await goalsTab.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/goals$/)
  // Add a goal: type into the form, Tab between fields, Enter on the button.
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Name').focus()
  await page.keyboard.type('Piano')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('6000')
  await add.getByRole('button', { name: 'Add goal' }).focus()
  await page.keyboard.press('Enter')
  await expect(
    page.getByRole('region', { name: 'Goal timeline' }).getByRole('link', { name: 'Piano', exact: true }),
  ).toBeVisible()
  // The scenario actions menu: open with Enter, move with the arrows.
  await page.getByRole('button', { name: /actions$/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Clone' })).toBeFocused()
  await page.keyboard.press('Escape')
  // The command palette and page help.
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.type('balance sheet')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/past\/balance-sheet/)
  await page.keyboard.press('F1')
  await expect(page.getByTestId('help-panel')).toBeVisible()
})
