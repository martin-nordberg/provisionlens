import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'

// FR-UI-21: Past's pages have a grouped list on the left like Setup's (the menu's icons, names and groups); one
// account's register has none, and its title leads back to Registers.

test("Past's list of pages, and the register's way back to Registers", async ({ page }) => {
  await installFsaMock(page)
  await page.goto('./?e2e')
  await page.getByRole('region', { name: 'Try a sample' }).getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })

  await openPage(page, 'Past', 'Balance Sheet')
  const nav = page.getByRole('navigation', { name: 'Past pages' })
  for (const group of ['Records', 'Statements', 'Net Worth', 'Spending', 'Income and Saving'])
    await expect(nav.getByRole('region', { name: group, exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Balance Sheet' })).toHaveAttribute('aria-current', 'page')
  await nav.getByRole('link', { name: 'Registers' }).click()
  await expect(page).toHaveURL(/#\/past\/registers$/)
  await expect(nav.getByRole('link', { name: 'Registers' })).toHaveAttribute('aria-current', 'page')

  // One account's register: no list, and "Registers › account" at the top.
  await page.locator('a[href*="/past/register/"]').first().click()
  await expect(page.getByRole('heading', { name: 'Bank : Checking' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Past pages' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Registers', exact: true }).click()
  await expect(page).toHaveURL(/#\/past\/registers$/)
  await expect(page.getByRole('navigation', { name: 'Past pages' })).toBeVisible()
})
