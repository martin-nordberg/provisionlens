import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock, readDiskBytes, setPickers } from './fsaMock.ts'
import { openPlan } from './plensHelpers.ts'

const minimal = readFileSync(new URL('../fixtures/minimal.yaml', import.meta.url), 'utf8')

async function run(page: Page, search: string, item: string | RegExp) {
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Command palette' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox').fill(search)
  await dialog.getByRole('option', { name: item }).click()
  await expect(dialog).toBeHidden()
}

test('the command palette filters and runs commands from each group', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/')

  // Without a file: File, Go to and Display commands, but no household commands.
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Command palette' })
  await expect(dialog.getByRole('option', { name: 'Open file…' })).toBeVisible()
  await expect(dialog.getByRole('option', { name: 'Retiring Years: Results' })).toBeVisible()
  await expect(dialog.getByRole('option', { name: 'Undo' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await openPlan(page, minimal, { at: '/retiring/setup' })
  await expect(page.getByRole('tablist', { name: 'Scenarios' })).toBeVisible()

  await run(page, 'retirement setup home', 'Home') // Retirement setup panel
  await expect(page.getByRole('heading', { name: 'Home', level: 2 })).toBeVisible()

  await run(page, 'results', 'Retiring Years: Results') // Go to
  await expect(page).toHaveURL(/#\/retiring\/results$/)

  await run(page, 'nominal', 'Show nominal dollars') // Display
  await expect(page.getByRole('radio', { name: 'Nominal $' })).toHaveAttribute('aria-checked', 'true')

  // Scenario: clone, then switch back through the palette.
  await page.getByRole('button', { name: 'Base case actions' }).click()
  await page.getByRole('menuitem', { name: 'Clone' }).click()
  const tabs = page.getByRole('tablist', { name: 'Scenarios' })
  await expect(tabs.getByRole('tab', { name: 'Base case (copy)' })).toHaveAttribute('aria-selected', 'true')
  await run(page, 'switch', 'Switch to Base case')
  await expect(tabs.getByRole('tab', { name: 'Base case', exact: true })).toHaveAttribute('aria-selected', 'true')

  await run(page, 'undo', 'Undo') // Edit: undoes the clone
  await expect(tabs.getByRole('tab')).toHaveCount(1)

  await setPickers(page, { save: 'Copy.plens' })
  await run(page, 'copy', 'Save a copy…') // File
  await expect.poll(async () => (await readDiskBytes(page, 'Copy.plens'))?.length ?? 0).toBeGreaterThan(0)
})
