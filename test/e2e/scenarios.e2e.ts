import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPlan, storedPlan } from './plensHelpers.ts'

const minimal = readFileSync(new URL('../fixtures/minimal.yaml', import.meta.url), 'utf8')

test('clone, rename and delete scenario tabs', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, minimal, { at: '/retiring/setup' })
  const tabs = page.getByRole('tablist', { name: 'Scenarios' })
  await expect(tabs.getByRole('tab')).toHaveCount(1)
  await page.getByRole('button', { name: 'Base case actions' }).click()
  await page.getByRole('menuitem', { name: 'Clone' }).click()
  await expect(tabs.getByRole('tab', { name: 'Base case (copy)' })).toHaveAttribute('aria-selected', 'true')
  await tabs.getByRole('tab', { name: 'Base case (copy)' }).dblclick()
  await page.getByLabel('Scenario name').fill('Retire later')
  await page.getByLabel('Scenario name').press('Enter')
  await expect(tabs.getByRole('tab', { name: 'Retire later' })).toBeVisible()
  await expect
    .poll(async () => ((await storedPlan(page)) as { scenarios: { name: string }[] }).scenarios.map((x) => x.name))
    .toContain('Retire later')
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Retire later actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(tabs.getByRole('tab')).toHaveCount(1)
})
