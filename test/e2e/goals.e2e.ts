import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P9.2 [FR-UI-19, RPT-BLD-1, RPT-BLD-2, RPT-BLD-7, FR-UI-24]: add a goal on the Goals page, see it on the timeline
// with its status, and open its page.

const yaml = `schemaVersion: 4
household:
  baseDate: 2027-01
  state: TX
  people:
    person1:
      name: Sam
      birthDate: 1988-03-15
      sex: female
      ss: { status: not_claiming }
scenarios:
  - id: base
    name: Base
    work:
      person1:
        salary: 110000
        retireAt: 2053-04
    accounts:
      - { id: cash, type: cash, balance: 20000 }
      - { id: fund, label: Goal fund, type: taxable, balance: 5000 }
      - { id: brokerage, type: taxable, balance: 40000 }
    expenses:
      items:
        - { label: Living, annual: 60000, start: 2027-01 }
    goals:
      - { id: car, kind: vehicle, name: Car, amount: 35000, date: 2029-06, funding: [fund] }
    simulation: { paths: 300 }
`

test('add a goal, see it on the timeline and open its page', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page, { 'goals.yaml': yaml })
  await page.goto('/?e2e&poolSize=2')
  await page.getByRole('button', { name: 'Open…' }).click()
  await openPage(page, 'Goals')

  const timeline = page.getByRole('region', { name: 'Goal timeline' })
  await expect(timeline.getByRole('link', { name: 'Car', exact: true })).toBeVisible()

  // Add a kitchen renovation in 2032, funded from the goal fund.
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Kind').selectOption({ label: 'Home project' })
  const name = add.getByLabel('Name')
  await name.fill('Kitchen')
  await name.press('Enter')
  const amount = add.getByLabel('Amount (today’s $)')
  await amount.fill('45000')
  await amount.press('Enter')
  const date = add.getByLabel('Date')
  await date.fill('2032-05')
  await date.press('Enter')
  await add.getByLabel('Funded from').selectOption('fund')
  await add.getByRole('button', { name: 'Add goal' }).click()

  // It's on the timeline, and once simulated, it has a status.
  await expect(timeline.getByRole('link', { name: 'Kitchen', exact: true })).toBeVisible()
  await expect(timeline.getByRole('link', { name: /^Kitchen: 2032, (On track|At risk|Off track)$/ })).toBeVisible({
    timeout: 60_000,
  })
  await expect(page.getByTestId('tile-must-haves')).toContainText('%')

  // Its page: the outlook, the funding chart and the account that funds it.
  await timeline.getByRole('link', { name: 'Kitchen', exact: true }).click()
  await expect(page).toHaveURL(/#\/goals\/g-[0-9a-f]{8}$/)
  await expect(page.getByRole('heading', { name: 'Kitchen', level: 2 })).toBeVisible()
  await expect(page.getByTestId('goal-probability')).toContainText('%')
  await expect(page.getByTestId('goal-required')).toContainText('$')
  await expect(page.getByRole('figure', { name: 'Reserve and needs (today’s $)' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Funding accounts' })).toContainText('Goal fund')
})
