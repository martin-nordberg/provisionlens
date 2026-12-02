import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openFile, openPlan, plensMenu, store } from './plensHelpers.ts'

// P6 exit [FR-STO-8, FR-UI-25]: the household's plan in the .plens file opens in Retiring Years, with the same
// recommendation after the file is closed and opened again; edits are saved into the file's plan.

const yaml = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 600',
)

async function recommendation(page: Page): Promise<string> {
  await openPage(page, 'Retiring Years', 'Console')
  const status = page.getByRole('region', { name: 'Recommendation' })
  await expect(status).toContainText('600 paths', { timeout: 60_000 })
  await expect(status).not.toContainText('preview')
  return (await page.getByTestId('recommendation').textContent()) ?? ''
}

test('the plan in the .plens file gives the same recommendation when it opens again', async ({ page }) => {
  test.setTimeout(180_000)
  await installFsaMock(page)
  await openPlan(page, yaml, { params: 'poolSize=3&autosaveMs=300' })
  const first = await recommendation(page)
  expect(first).toMatch(/^Claim at /)

  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted')
  await plensMenu(page, 'Close file')
  await openFile(page)
  expect(await recommendation(page)).toBe(first)

  // An edit in Setup is written back to the file's plan.
  await openPage(page, 'Retiring Years', 'Setup')
  await page
    .getByRole('navigation', { name: 'Setup sections' })
    .getByRole('button', { name: /^Household/ })
    .click()
  await page.getByLabel('Name').first().fill('Jordan')
  await page.getByLabel('Name').first().press('Enter')
  await expect
    .poll(async () => {
      const p = await store<{ doc: { household: { people: { person1: { name: string } } } } } | null>(
        page,
        'request',
        'planGet',
        {},
      )
      return p?.doc.household.people.person1.name
    })
    .toBe('Jordan')
})
