import { expect, test } from '@playwright/test'

// P10.6 [FR-HLP-12, FR-PRD-2]: About shows the version and copies diagnostics; after an update the app says what's new.

test('About: the version, copy diagnostics, release notes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('./#/help/about')
  await expect(page.getByText(/^Version \d+\.\d+\.\d+$/)).toBeVisible()
  await page.getByRole('button', { name: 'Copy diagnostics' }).click()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toMatch(/^ProvisionLens \d+\.\d+\.\d+\nRule tables: IRS tax \d{4}/)
  expect(text).toContain('Recent errors')
  await page.getByRole('link', { name: 'Release notes' }).click()
  await expect(page.getByRole('heading', { name: 'Release notes', level: 1 })).toBeVisible()
})

test('after an update, what’s new', async ({ page }) => {
  await page.goto('./')
  await page.evaluate(() => localStorage.setItem('plens-last-version', '0.0.1'))
  await page.reload()
  await expect(page.getByText(/ProvisionLens was updated to \d+\.\d+\.\d+/)).toBeVisible()
  await page.getByRole('button', { name: 'What’s new' }).click()
  await expect(page.getByRole('heading', { name: 'Release notes', level: 1 })).toBeVisible()
  // Once per version.
  await page.reload()
  await expect(page.getByText(/ProvisionLens was updated/)).toHaveCount(0)
})
