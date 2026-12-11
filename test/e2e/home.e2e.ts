import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { createFile } from './plensHelpers.ts'

// P10.4 [FR-UI-34, FR-HLP-4, FR-HLP-5]: the Dashboard checklist tracks the setup tasks and hides when dismissed; tiles
// can be hidden; pages with no data show an empty state.

test('a new file: the checklist, and empty states', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await openPage(page, 'Dashboard')
  const list = page.getByRole('region', { name: 'Getting started' })
  // No wages account yet, so no paycheck templates are needed (P15.11).
  await expect(list).toContainText('1 of 8 done')
  await expect(list.getByTestId('step-1')).toHaveAttribute('data-current', 'true')
  await expect(list.getByRole('link', { name: 'A budget' })).toHaveCount(0)
  await expect(list.getByRole('link', { name: 'Accounts with roles' })).toHaveAttribute('href', /#\/onboarding$/)

  await openPage(page, 'Past', 'Balance Sheet')
  await expect(page.getByTestId('empty-state')).toContainText('No transactions yet')
  await openPage(page, 'Goals')
  await expect(page.getByTestId('empty-state')).toContainText('No plan yet')
  await openPage(page, 'Setup', 'Family')
  await expect(page.getByTestId('empty-state')).toContainText('No plan yet')
  // The file's own items work without a plan.
  await openPage(page, 'Setup', 'Vendors')
  await expect(page.getByRole('heading', { name: 'Vendors', level: 2 })).toBeVisible()
})

test('a sample: most tasks done; dismissing hides the checklist; tiles can be hidden', async ({ page }) => {
  test.setTimeout(90_000)
  await installFsaMock(page)
  await page.goto('/?e2e')
  await page.getByRole('region', { name: 'Try a sample' }).getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
  await openPage(page, 'Dashboard')
  const list = page.getByRole('region', { name: 'Getting started' })
  await expect(list).toContainText('7 of 8 done', { timeout: 30_000 })
  await expect(page.getByTestId('check-import')).toHaveAttribute('data-done', 'false')
  await list.getByRole('button', { name: 'Dismiss' }).click()
  await expect(list).toBeHidden()

  // The dashboard's tiles; the Past links below them have a "Net Worth" group heading.
  const dashboard = page.getByRole('region', { name: 'Dashboard' })
  await expect(dashboard.getByRole('heading', { name: 'Net worth', exact: true })).toBeVisible()
  await expect(dashboard.getByRole('heading', { name: 'Goals' })).toBeVisible()
  await page.getByRole('button', { name: 'Customize tiles' }).click()
  await page.getByRole('group', { name: 'Tiles shown' }).getByLabel('Net worth').uncheck()
  await expect(dashboard.getByRole('heading', { name: 'Net worth', exact: true })).toBeHidden()
  // The choice is kept in this browser: a reload (which closes the sample) and the sample again.
  await page.reload()
  await page.getByRole('region', { name: 'Try a sample' }).getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
  await openPage(page, 'Dashboard')
  const again = page.getByRole('region', { name: 'Dashboard' })
  await expect(again.getByRole('heading', { name: 'Goals' })).toBeVisible()
  await expect(again.getByRole('heading', { name: 'Net worth', exact: true })).toHaveCount(0)
})
