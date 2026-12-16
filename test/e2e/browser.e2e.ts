import { expect, test } from './coverage.ts'

test('unsupported browser message', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Chromium-based browser required' })).toBeVisible()
})
