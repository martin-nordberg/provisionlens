import { expect, test } from './coverage.ts'

test('app loads', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible()
})
