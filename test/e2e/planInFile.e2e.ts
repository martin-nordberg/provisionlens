import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock, setPickers } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { createFile, plensMenu, store } from './plensHelpers.ts'

// P6 exit [FR-STO-8, FR-MIG-2, FR-UI-25]: the household's plan, imported into the .plens file, opens in Retiring Years
// with the same recommendation as the household YAML file; edits are saved into the file's plan.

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

test('the plan in the .plens file gives the same recommendation as the YAML file', async ({ page }) => {
  test.setTimeout(180_000)
  await installFsaMock(page, { 'full.yaml': yaml })
  await page.goto('/?e2e&poolSize=3')
  await page.getByRole('button', { name: 'Open…' }).click()
  const fromYaml = await recommendation(page)
  expect(fromYaml).toMatch(/^Claim at /)

  // Close the YAML household, create a .plens file and import the household into it.
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Close', exact: true }).click()
  await createFile(page, undefined)
  await setPickers(page, { open: 'full.yaml' })
  await plensMenu(page, 'Import household YAML into this file…')
  await page.getByRole('dialog', { name: 'Import full.yaml' }).getByRole('button', { name: 'Import' }).click()
  await expect(page.getByText(/Imported the plan from full\.yaml/)).toBeVisible()

  expect(await recommendation(page)).toBe(fromYaml)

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
