import { expect, test } from '@playwright/test'

test('unsupported browser message', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined })
  })
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Chromium-based browser required' })).toBeVisible()
})
