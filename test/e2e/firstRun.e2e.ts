import { expect, test } from '@playwright/test'

// P11.3 [FR-PRD-7]: the educational disclaimer on first run, then always in the status bar.

test.use({ storageState: { cookies: [], origins: [] } })

test('the disclaimer shows on first run, once', async ({ page }) => {
  await page.goto('./')
  const dialog = page.getByRole('dialog', { name: 'Welcome to ProvisionLens' })
  await expect(dialog).toContainText('not financial, tax or legal advice')
  await dialog.getByRole('button', { name: 'I understand' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Educational planning tool — not financial, tax or legal advice/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'Welcome to ProvisionLens' })).toHaveCount(0)
})
