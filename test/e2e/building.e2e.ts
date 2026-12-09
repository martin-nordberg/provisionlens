import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan, PLAN_SCHEMA } from './plensHelpers.ts'

// P8.6 [FR-BLD-5, FR-BLD-6, FR-UI-21, D: OQ-UI-4]: the shared Console for the working years: a savings-rate lever
// moves the outcome in both phases, against a pinned baseline.

const yaml = `schemaVersion: ${PLAN_SCHEMA}
household:
  baseDate: 2027-01
  state: TX
  people:
    person1:
      name: Sam
      birthDate: 1992-03-15
      sex: female
      ss: { status: not_claiming }
      earningsRecord:
        - { year: 2023, amount: 70000 }
        - { year: 2024, amount: 75000 }
        - { year: 2025, amount: 80000 }
scenarios:
  - id: base
    name: Base
    work:
      person1:
        salary: 95000
        retireAt: 2057-04
        contributions:
          - { account: k401, percent: 0.04, match: [{ rate: 1, upTo: 0.04 }] }
    accounts:
      - { id: k401, type: traditional_401k, owner: person1, balance: 30000, currentEmployer: true }
      - { id: roth, type: roth_ira, owner: person1, balance: 10000 }
      - { id: cash, type: cash, balance: 15000 }
      - { id: brokerage, type: taxable, balance: 20000 }
    debts:
      - { label: Car, kind: auto, balance: 18000, asOf: 2026-12, rate: 0.07, payment: 450 }
    expenses:
      items:
        - { label: Living, annual: 52000, start: 2027-01 }
    simulation: { paths: 300 }
`

test('a savings-rate lever moves both phases', async ({ page }) => {
  test.setTimeout(180_000)
  await installFsaMock(page)
  await openPlan(page, yaml, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Building Years', 'Console')

  // The Console opens on the working years: saving, debt and net worth.
  const phase = page.getByRole('radiogroup', { name: 'Phase' })
  await expect(phase.getByRole('radio', { name: 'Working years' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('tile-debt-free')).toContainText(/20\d\d/)
  await expect(page.getByRole('button', { name: 'Pin baseline' })).toBeEnabled({ timeout: 90_000 })
  // Pin once the paths' detail is in (the net worth chart draws from it), so the baseline carries net worth.
  const charts = page.getByRole('region', { name: 'Charts' })
  await charts.getByRole('tab', { name: 'Net worth' }).click()
  await expect(charts.getByRole('figure')).toBeVisible({ timeout: 90_000 })
  await page.getByRole('button', { name: 'Pin baseline' }).click()

  const lever = page.locator('[data-lever="Retirement savings rate"] input')
  await lever.fill('30%')
  await lever.press('Enter')
  await expect(page.getByRole('tablist', { name: 'Scenarios' })).toContainText('1 what-if')
  await expect(page.getByTestId('tile-net-worth')).toContainText('vs baseline', { timeout: 90_000 })

  // In the retirement phase, the outcome moves too.
  await phase.getByRole('radio', { name: 'Retirement' }).click()
  await expect(page.getByRole('region', { name: 'Recommendation' })).toBeVisible()
  await expect(page.getByTestId('kpi-tiles')).toContainText('vs baseline', { timeout: 90_000 })
  await expect(page.getByRole('region', { name: 'Working years' })).toBeHidden()
})
