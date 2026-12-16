import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan, storedPlan } from './plensHelpers.ts'

// D3 (code review 2026-12-15): earlier versions of the plan are kept in the file, and File settings restores one.

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8')

test('File settings lists earlier plan versions and restores one, without touching the ledger', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { at: '/setup/family' })
  const plan = (await storedPlan(page))!
  const scenarios = plan.scenarios as { name: string }[]
  const original = scenarios[0]!.name
  // A change to the plan: the version before it is kept.
  await page.evaluate(
    async (doc) => {
      const w = window as unknown as {
        provisionlensStore: { request(command: string, req: unknown): Promise<unknown> }
        provisionlensLoadPlan(): Promise<boolean>
      }
      await w.provisionlensStore.request('planPut', { doc })
      await w.provisionlensLoadPlan()
    },
    { ...plan, scenarios: scenarios.map((s, i) => (i === 0 ? { ...s, name: 'A mistake' } : s)) },
  )
  await openPage(page, 'Setup', 'File settings')
  const list = page.getByTestId('settings-plan-history')
  await expect(list.locator('li')).toHaveCount(1)
  await list.getByRole('button', { name: 'Restore…' }).click()
  await expect(page.getByText('The ledger isn’t changed')).toBeVisible()
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(page.getByText(/Restored the plan from/)).toBeVisible()
  expect(((await storedPlan(page))!.scenarios as { name: string }[])[0]!.name).toBe(original)
  // The plan as it was before the restore is kept too.
  await expect(list.locator('li')).toHaveCount(2)
})
