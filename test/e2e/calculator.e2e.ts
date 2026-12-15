import { expect, test } from '@playwright/test'

// P20.1 [FR-UI-38]: the calculator line, on any page, from the header's calculator button.

test('the calculator works out an amount, copies it and closes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#/help')
  const button = page.getByRole('button', { name: 'Calculator', exact: true })
  const line = page.getByRole('region', { name: 'Calculator' })
  const field = line.getByLabel('Calculate')
  const answer = page.getByTestId('calculator-answer')

  // The button opens it, focused, and closes it again.
  await button.click()
  await expect(line).toBeVisible()
  await expect(field).toBeFocused()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  await expect(line).toHaveCount(0)

  // The answer follows after a pause; a bad calculation says what's wrong.
  await button.click()
  await field.fill('2*300.45 + 567.12')
  await expect(answer).toHaveText('1,168.02')
  await field.fill('2 +')
  await expect(answer).toHaveText('The expression is incomplete.')
  // It stays open as pages change.
  await page.goto('/#/help/about')
  await expect(line).toBeVisible()

  // Copy to clipboard copies the answer without separators and closes the line.
  await field.fill('$1,000 * 3 / 4')
  await field.press('Enter')
  await expect(answer).toHaveText('750.00')
  await line.getByRole('button', { name: 'Copy to clipboard' }).click()
  await expect(line).toHaveCount(0)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('750.00')

  // The X and Escape close it too.
  await button.click()
  await line.getByRole('button', { name: 'Close the calculator' }).click()
  await expect(line).toHaveCount(0)
  await button.click()
  await field.press('Escape')
  await expect(line).toHaveCount(0)
})
