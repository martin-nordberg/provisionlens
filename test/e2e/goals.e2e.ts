import { expect, test } from './coverage.ts'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan, PLAN_SCHEMA } from './plensHelpers.ts'

// P9.2 [FR-UI-19, RPT-BLD-1, RPT-BLD-2, RPT-BLD-7, FR-UI-24]: add a goal on the Goals page, see it on the timeline
// with its status, and open its page.

const yaml = `schemaVersion: ${PLAN_SCHEMA}
household:
  baseDate: 2027-01
  state: TX
  people:
    person1:
      name: Sam
      birthDate: 1988-03-15
      sex: female
      ss: { status: not_claiming }
      earningsRecord:
        - { year: 2024, amount: 90000 }
        - { year: 2025, amount: 95000 }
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
      - { id: car, kind: vehicle, name: Car, amount: 35000, date: 2029-06 }
      - id: boat
        name: Boat
        amount: 30000
        importance: nice
        flexible: { earliest: 2028-06, latest: 2036-06 }
        funding: [brokerage]
        contribution: { plan: fixed, amount: 500, period: month }
    simulation: { paths: 300 }
`

test('add a goal, see it on the timeline and open its page', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await openPlan(page, yaml, { params: 'poolSize=2', at: '/setup/family' })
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

test('a flexible goal finds its earliest affordable date; goal levers show in the Console', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await openPlan(page, yaml, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  await page.getByRole('region', { name: 'Goal timeline' }).getByRole('link', { name: 'Boat', exact: true }).click()
  const found = page.getByTestId('earliest-date')
  await expect(found).toContainText(/20(2[89]|3[0-6])-06/, { timeout: 60_000 })
  await expect(found).toContainText('% of outcomes')
  await found.getByRole('button', { name: 'Use this date' }).click()
  await expect(found.getByRole('button', { name: 'Use this date' })).toBeHidden()

  // [FR-BLD-6] Each goal has levers in the Console.
  await openPage(page, 'Building Years', 'Console')
  await expect(page.locator('[data-lever="Car: amount"]')).toBeVisible()
  await expect(page.locator('[data-lever="Boat: saving per month"]')).toBeVisible()
})

test('a college goal from a preset, funded by a 529', async ({ page }) => {
  test.setTimeout(120_000)
  const withChild = yaml
    .replace('  people:\n', '  dependents:\n    - { name: Ava, birthDate: 2016-04-01 }\n  people:\n')
    .replace(
      '      - { id: brokerage, type: taxable, balance: 40000 }',
      '      - { id: brokerage, type: taxable, balance: 40000 }\n      - { id: edu, label: Ava 529, type: education_529, balance: 15000 }',
    )
  await installFsaMock(page)
  await openPlan(page, withChild, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Kind').selectOption({ label: 'College' })
  await add.getByLabel('Funded from').selectOption('edu')
  await add.getByRole('button', { name: 'Add goal' }).click()
  await page.getByRole('region', { name: 'Goal timeline' }).getByRole('link', { name: 'College', exact: true }).click()
  const college = page.locator('section', { has: page.getByRole('heading', { name: 'College', exact: true }) })
  await college.getByLabel('Child').selectOption('Ava')
  await college.getByLabel('Cost basis').selectOption({ label: 'Private nonprofit' })
  // Ava turns 18 in 2034: four school years on the timeline, and what's left in the 529 afterwards.
  await openPage(page, 'Goals')
  await expect(
    page.getByRole('region', { name: 'Goal timeline' }).getByRole('link', { name: /^College: 2034–2037, / }),
  ).toBeVisible({ timeout: 60_000 })
})

test('rent vs. buy: the full plan as a pair of scenarios, and the quick comparison', async ({ page }) => {
  test.setTimeout(120_000)
  const buyer = yaml
    .replace(
      '        - { label: Living, annual: 60000, start: 2027-01 }',
      '        - { label: Living, annual: 40000, start: 2027-01 }\n        - { label: Rent, annual: 24000, start: 2027-01 }',
    )
    .replace(
      '    simulation: { paths: 300 }',
      '      - { id: home, kind: house, name: First home, amount: 380000, date: 2030-04, funding: [fund], house: { rentLine: Rent } }\n    simulation: { paths: 300 }',
    )
  await installFsaMock(page)
  await openPlan(page, buyer, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Building Years', 'Rent vs. buy')
  await expect(page.getByTestId('rvb-quick-break-even')).toContainText(
    /Buying (is ahead after \d+ years?|doesn’t catch up)/,
  )
  await expect(page.getByRole('table', { name: 'Sensitivity' })).toContainText('Home appreciation +1 point')
  await expect(page.getByTestId('rvb-full-break-even')).toContainText(
    /Buying (is ahead from 20\d\d|doesn’t catch up)/,
    {
      timeout: 60_000,
    },
  )
  await expect(page.getByRole('figure', { name: 'Net worth, buy vs. rent (today’s $)' })).toBeVisible()
})

test('a debt-free goal reports the extra payment needed; Debt payoff compares strategies', async ({ page }) => {
  test.setTimeout(120_000)
  const owing = yaml.replace(
    '    goals:\n',
    '    debts:\n      - { label: Car, kind: auto, balance: 18000, asOf: 2026-12, rate: 0.07, payment: 450 }\n      - { label: Card, kind: credit-card, balance: 6000, asOf: 2026-12, rate: 0.22, payment: 180 }\n    goals:\n      - { id: free, kind: debt-free, name: Debt-free, date: 2029-12, debtFree: { includeMortgage: false } }\n',
  )
  await installFsaMock(page)
  await openPlan(page, owing, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  await page
    .getByRole('region', { name: 'Goal timeline' })
    .getByRole('link', { name: 'Debt-free', exact: true })
    .click()
  await expect(page.getByTestId('extra-needed')).toContainText(
    /An extra \$[\d,]+ a month, highest rate first, pays these off by 2029-12/,
  )
  await expect(page.getByRole('table', { name: 'Payoff strategies' })).toContainText('Smallest balance first')

  await openPage(page, 'Building Years', 'Debt payoff')
  await expect(page.getByRole('figure', { name: 'Balance per loan (nominal)' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Mortgage' })).toContainText('no mortgage')
})

test('family goals: a new child from the form, a career break’s report, gifts above the exclusion', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const fam = yaml.replace(
    '    goals:\n',
    '    goals:\n      - { id: brk, kind: career-break, name: Leave, date: 2030-01, end: 2030-12, careerBreak: { cut: 1 } }\n      - { id: help, kind: adult-children, name: Help the kids, gifts: [{ child: Ava, date: 2031-05, amount: 25000 }] }\n',
  )
  await installFsaMock(page)
  await openPlan(page, fam, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Kind').selectOption({ label: 'New child or adoption' })
  await add.getByRole('button', { name: 'Add goal' }).click()
  const timeline = page.getByRole('region', { name: 'Goal timeline' })
  await timeline.getByRole('link', { name: 'New child or adoption', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New child', exact: true })).toBeVisible()
  await expect(page.getByLabel('Infant care (0–2)')).toHaveValue(/15,000/)

  await openPage(page, 'Goals')
  await timeline.getByRole('link', { name: 'Leave', exact: true }).click()
  await expect(page.getByTestId('break-report')).toContainText(/stays funded|run out/)

  await openPage(page, 'Goals')
  await timeline.getByRole('link', { name: 'Help the kids', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'gift tax return' })).toContainText('2031: gifts to Ava')
})

test('a home repair reserve from the form, with its components and steady funding', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await openPlan(page, yaml, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Kind').selectOption({ label: 'Home repair reserve' })
  await add.getByLabel('Funded from').selectOption('fund')
  await add.getByRole('button', { name: 'Add goal' }).click()
  // The roof falls due in 2040, the water heater and appliances in 2032.
  const timeline = page.getByRole('region', { name: 'Goal timeline' })
  await expect(timeline.getByRole('link', { name: /^Home repair reserve: 2032–20\d\d, / })).toBeVisible({
    timeout: 60_000,
  })
  await timeline.getByRole('link', { name: 'Home repair reserve', exact: true }).click()
  await expect(page.getByRole('grid', { name: 'Components' })).toContainText('Roof')
  await expect(page.getByTestId('repair-funding')).toContainText('$2,187 a year')
})

test('financial independence and the earliest retirement date', async ({ page }) => {
  test.setTimeout(180_000)
  const fi = yaml.replace(
    '    goals:\n',
    '    goals:\n      - { id: fi, kind: financial-independence, name: Independence, date: 2045-01 }\n',
  )
  await installFsaMock(page)
  await openPlan(page, fi, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  await page
    .getByRole('region', { name: 'Goal timeline' })
    .getByRole('link', { name: 'Independence', exact: true })
    .click()
  await expect(page.getByTestId('fi-required')).toContainText('25 × spending')
  await expect(page.getByTestId('fi-bridge')).toContainText(/Covered|Short/)
  await expect(page.getByTestId('fi-chance')).toContainText('%', { timeout: 60_000 })

  await openPage(page, 'Building Years', 'Earliest retirement')
  const sam = page.getByRole('table', { name: 'Earliest dates for Sam' })
  await expect(sam).toContainText('95%', { timeout: 120_000 })
  await expect(sam).toContainText(/20\d\d-04|not by 70/)
})

test('gift bunching compared with giving yearly', async ({ page }) => {
  test.setTimeout(120_000)
  const give = yaml.replace(
    '    goals:\n',
    '    goals:\n      - { id: tithe, kind: gift-bunching, name: Church, amount: 12000, date: 2027-01, end: 2032-12, deductible: charity, bunching: { years: 3 } }\n',
  )
  await installFsaMock(page)
  await openPlan(page, give, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  await page.getByRole('region', { name: 'Goal timeline' }).getByRole('link', { name: 'Church', exact: true }).click()
  const table = page.getByRole('table', { name: 'Bunching compared' })
  await expect(table).toContainText('3 years')
  await expect(table.getByRole('row').filter({ hasText: '3 years' })).toContainText('2027, 2030')
})

test('a child’s own account and a sabbatical trip', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await openPlan(
    page,
    yaml.replace('  people:\n', '  dependents:\n    - { name: Ava, birthDate: 2016-04-01 }\n  people:\n'),
    { params: 'poolSize=2', at: '/setup/family' },
  )
  await openPage(page, 'Goals')
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Kind').selectOption({ label: 'Child’s own account' })
  await add.getByRole('button', { name: 'Add goal' }).click()
  const timeline = page.getByRole('region', { name: 'Goal timeline' })
  await timeline.getByRole('link', { name: 'Child’s own account', exact: true }).click()
  await expect(page.getByText('not in the money for your goals and retirement')).toBeVisible()

  await openPage(page, 'Goals')
  await add.getByLabel('Kind').selectOption({ label: 'Trip or sabbatical' })
  await add.getByRole('button', { name: 'Add goal' }).click()
  await timeline.getByRole('link', { name: 'Trip or sabbatical', exact: true }).click()
  await page.getByLabel('Sabbatical (time off work)').click()
  await expect(page.getByRole('heading', { name: 'Career break', exact: true })).toBeVisible()
})

test('a one-time cost is a goal: Expenses has no one-time column, and the goal is on the timeline', async ({
  page,
}) => {
  // P15.8 [U6]: every one-time expense item is a goal; the offer to convert went with it.
  test.setTimeout(120_000)
  const old = yaml.replace(
    '        - { label: Living, annual: 60000, start: 2027-01 }',
    '        - { label: Living, annual: 60000, start: 2027-01 }\n        - { label: Roof, annual: 25000, start: 2031-05, oneTime: true }',
  )
  await installFsaMock(page)
  await openPlan(page, old, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  await expect(page.getByRole('region', { name: 'Convert to goals' })).toHaveCount(0)
  await expect(
    page.getByRole('region', { name: 'Goal timeline' }).getByRole('link', { name: 'Roof', exact: true }),
  ).toBeVisible()
})

test('whole-life reports, saving and limits, and Compare with goals', async ({ page }) => {
  test.setTimeout(180_000)
  const saver = yaml
    .replace(
      '        retireAt: 2053-04\n',
      '        retireAt: 2053-04\n        contributions:\n          - { account: k401, percent: 0.05, match: [{ rate: 1, upTo: 0.04 }] }\n',
    )
    .replace(
      '      - { id: cash, type: cash, balance: 20000 }',
      '      - { id: k401, type: traditional_401k, owner: person1, balance: 30000, currentEmployer: true }\n      - { id: cash, type: cash, balance: 20000 }',
    )
  await installFsaMock(page)
  await openPlan(page, saver, { params: 'poolSize=2', at: '/setup/family' })

  await openPage(page, 'Goals', 'Whole life')
  await expect(page.getByRole('figure', { name: 'Net worth, past and future' })).toBeVisible()
  await expect(page.getByRole('figure', { name: /^Income sources over life/ })).toBeVisible({ timeout: 90_000 })
  await expect(page.getByRole('figure', { name: /^Taxes over life/ })).toBeVisible()
  await expect(page.getByRole('figure', { name: /^Spending over life/ })).toBeVisible()
  await expect(page.getByRole('figure', { name: /^Giving over life/ })).toBeVisible()

  await openPage(page, 'Building Years', 'Saving and limits')
  await expect(page.getByRole('figure', { name: 'Allocation by year (where the surplus goes)' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Contributions and limits' })).toContainText('401(k) deferrals')

  await openPage(page, 'Retiring Years', 'Compare')
  await page.getByRole('button', { name: 'Compare scenarios' }).click()
  const table = page.getByTestId('compare-table')
  await expect(table).toContainText('Must-haves funded', { timeout: 90_000 })
  await expect(table).toContainText('Savings rate (working years)')
})

// UI issues 2026-12-16: the goal list is soonest first, and a text column after a number column doesn't touch it.
test('the goal list is in date order, its columns spaced apart', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, yaml, { params: 'poolSize=2', at: '/setup/family' })
  await openPage(page, 'Goals')
  const list = page.getByRole('region', { name: 'Goal list' })
  // The boat (flexible, from 2028-06) was entered after the car (2029-06).
  await expect(list.locator('tbody tr td:first-child')).toHaveText(['Boat', 'Car'])
  // Importance follows Amount, and Status follows Chance funded: each starts 12 px (pl-3) after the number.
  for (const heading of ['Importance', 'Status']) {
    const th = list.getByRole('columnheader', { name: heading, exact: true })
    await expect(th).toHaveCSS('padding-left', '12px')
  }
  await expect(list.locator('tbody tr').first().locator('td').nth(4)).toHaveCSS('padding-left', '12px')
  // A text column after another text column is unchanged.
  await expect(list.getByRole('columnheader', { name: 'Kind', exact: true })).toHaveCSS('padding-left', '0px')
})
