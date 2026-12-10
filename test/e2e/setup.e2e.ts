import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock, setPickers } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { createFile, openPlan, PLAN_SCHEMA, storedPlan } from './plensHelpers.ts'

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8')

const section = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Setup sections' })
    .getByRole('link', { name: new RegExp(`^${name}( \\(incomplete\\))?$`) })

test('the Setup tab: grouped items, and it reopens the last one', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full)
  await openPage(page, 'Setup')
  const nav = page.getByRole('navigation', { name: 'Setup sections' })
  // Facts, then assumptions (P15.11, U9): the household's facts and the ledger's fact pages, then each phase.
  for (const group of ['Household', 'Building Years', 'Retiring Years', 'File'])
    await expect(nav.getByRole('region', { name: group })).toBeVisible()
  await expect(nav.getByRole('region', { name: 'Accounting' })).toHaveCount(0)
  await expect(nav.getByRole('region', { name: 'Household' }).getByRole('link')).toHaveText([
    'Family',
    'Accounts and categories',
    /^Role map/,
    'Vendors',
    /^Paychecks/,
  ])
  await expect(nav.getByRole('region', { name: 'Building Years' }).getByRole('link')).toHaveText([
    /^Work and pay/,
    'Saving',
    'Debts',
  ])
  await expect(nav.getByRole('region', { name: 'Retiring Years' }).getByRole('link')).toHaveText([
    'Earnings history',
    'Social Security',
    'Accounts in the plan',
    'Home',
    'Other income',
    'Inheritances',
    'Spending',
    'Health care',
    'Assumptions',
    'Strategy',
  ])
  // The plan's items edit the active scenario, so its tabs show across Setup; each plan item's title says whether it
  // is the same in every scenario. The file's own items say neither.
  await expect(page.getByRole('tablist', { name: 'Scenarios' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Family (all scenarios)', level: 2 })).toBeVisible()
  await nav.getByRole('link', { name: 'Work and pay' }).click()
  await expect(page.getByRole('heading', { name: 'Work and pay (this scenario)', level: 2 })).toBeVisible()
  await nav.getByRole('link', { name: /^Social Security/ }).click()
  await expect(page.getByRole('heading', { name: 'Social Security (all scenarios)', level: 2 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Trust fund (this scenario)', level: 3 })).toBeVisible()
  await nav.getByRole('link', { name: 'Role map' }).click()
  await expect(page.getByRole('heading', { name: 'Role map', exact: true, level: 2 })).toBeVisible()
  await nav.getByRole('link', { name: 'Family' }).click()
  await expect(page).toHaveURL(/#\/setup\/family$/)
  await nav.getByRole('link', { name: 'Vendors' }).click()
  await expect(page).toHaveURL(/#\/setup\/vendors$/)
  await expect(page.getByRole('heading', { name: 'Vendors', level: 2 })).toBeVisible()
  await openPage(page, 'Past')
  await openPage(page, 'Setup')
  await expect(page).toHaveURL(/#\/setup\/vendors$/)
  await expect(nav.getByRole('link', { name: 'Vendors' })).toHaveAttribute('aria-current', 'page')
  // The tab's menu lists the items under their groups.
  await openPage(page, 'Setup', 'File settings')
  await expect(page).toHaveURL(/#\/setup\/file$/)
})

// P12.6: every row of the inventory in docs/setup-consolidation.md is reachable from the Setup tab.
const INVENTORY: [item: string, shows: (string | RegExp)[]][] = [
  ['Family', ['Base date (month)', 'State of residence', 'Dependents', 'Moves']],
  // Projected earnings is Work and pay's advanced view (P15.7, Q7).
  ['Work and pay', ['Changes to pay', 'Bonuses', 'Saving from pay', 'Business', 'Year-by-year earnings (advanced)']],
  ['Home', ['We own a home', 'Mortgage', 'Sale']],
  ['Accounts and categories', ['New category']],
  ['Role map', ['Roles']],
  ['Vendors', ['Add vendor']],
  ['Paychecks', [/^No account has the Wages and salary role yet/]],
  ['Saving', ['Where a surplus goes', 'Where a shortfall comes from', 'Emergency fund (months)']],
  ['Debts', ['Extra a month']],
  ['Earnings history', ['IRMAA lookback (actual MAGI before the model starts)', /^Statement cross-check/]],
  ['Social Security', ['Planned claiming month', /^Trust fund/]],
  ['Accounts in the plan', ['From the ledger', 'Planned accounts', 'Inherited IRAs']],
  ['Inheritances', ['Inherited real estate']],
  ['Other income', ['Pensions and annuities', 'Other income']],
  [
    'Spending',
    ['Survivor spending fraction', 'Bequest target (real, after tax)', 'Spending changes', 'Modeled elsewhere'],
  ],
  ['Health care', ['Medicare (per person)', 'Medical inflation above CPI']],
  ['Assumptions', ['Returns', 'Inflation (AR(1))', 'Longevity', 'Future federal tax', 'Simulation', 'Other']],
  ['Strategy', ['Withdrawal strategy', 'Recommendation', 'Roth conversions']],
  ['File settings', ['Encryption', 'Backup folder']],
]

test('every item of the old Setup screens is reachable from the Setup tab', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, full, { at: '/setup/family' })
  const main = page.locator('main')
  for (const [item, shows] of INVENTORY) {
    await section(page, item).click()
    await expect(page.getByRole('heading', { name: item, level: 2 })).toBeVisible()
    // A heading, label or text, or a table of that name.
    for (const text of shows)
      await expect(
        main
          .getByText(text, typeof text === 'string' ? { exact: true } : {})
          .or(main.getByRole('grid', { name: text, exact: true }))
          .first(),
      ).toBeVisible()
  }
})

async function openFull(page: Page) {
  await installFsaMock(page)
  await openPlan(page, full, { at: '/setup/family' })
}

test('setup sections show the loaded household', async ({ page }) => {
  await openFull(page)
  await expect(page.getByRole('navigation', { name: 'Setup sections' })).toBeVisible()
  await section(page, 'Earnings history').click()
  await expect(page.getByTestId('pia-summary-person1')).toContainText('Statement cross-check')
  await expect(page.getByRole('grid', { name: 'Earnings record' })).toContainText('1983')
  await section(page, 'Accounts in the plan').click()
  await expect(page.getByRole('grid', { name: 'Planned accounts' })).toContainText('$650,000')
  await expect(page.getByRole('grid', { name: 'Inherited IRAs' })).toContainText('1938-07-01')
  await page.screenshot({ path: 'test-results/setup-accounts.png', fullPage: true })
  await section(page, 'Spending').click()
  // The fixture's entered "Living" is the scenario's own Needs (P15.10); its one-time "Roof + kitchen" is a goal (P15.8).
  await expect(page.getByLabel('Needs', { exact: true })).toHaveValue(/72,000/)
  await expect(page.getByTestId('spending-groups')).toContainText('Overridden in this scenario.')
  await expect(page.getByTestId('spending-groups')).not.toContainText('Roof + kitchen')
  await section(page, 'Home').click()
  const note = page.getByTestId('mortgage-note')
  await expect(note).toContainText('Paid off in Aug 2031 (56 more payments)')
  // The mortgage is a debt (P15.3): this fixture has no ledger, so it's a planned debt on Debts. Paying more
  // shortens the loan: n = −ln(1 − 92,340·0.003125/2,500) / ln(1.003125) = 39.3 -> 40.
  await note.getByRole('link', { name: 'Debts' }).click()
  const planned = page.getByRole('grid', { name: 'Planned debts' })
  await expect(planned).toContainText('Mortgage')
  const payment = async () => {
    const headers = (await planned.getByRole('columnheader').allTextContents()).map((h) => h.trim())
    return planned.getByRole('row').nth(1).getByRole('gridcell').nth(headers.indexOf('Monthly payment'))
  }
  await (await payment()).click()
  await page.keyboard.type('2500')
  await page.keyboard.press('Enter')
  await section(page, 'Home').click()
  await expect(note).toContainText('Paid off in Apr 2030 (40 more payments)')
  await note.getByRole('link', { name: 'Debts' }).click()
  await (await payment()).click()
  await page.keyboard.type('250')
  await page.keyboard.press('Enter')
  await section(page, 'Home').click()
  await expect(page.getByRole('alert')).toContainText('more than its monthly interest ($288.56)')
  await expect(page.getByLabel('Property tax reduction')).toHaveCount(0) // no replacement home
})

// A household with only the facts the schema requires, as the guided setup's first questions give.
const bare = `schemaVersion: ${PLAN_SCHEMA}
household:
  people:
    person1: { birthDate: 1961-05-14, sex: male, ss: { status: not_claiming } }
    person2: { birthDate: 1963-02-02, sex: female, ss: { status: claiming, currentMonthly: 1400, claimedDate: 2025-03 } }
scenarios:
  - { id: base, name: Base case }
`

test('enter a household by hand and it is saved in the file', async ({ page }) => {
  await installFsaMock(page)
  await openPlan(page, bare, { at: '/setup/family' })
  await expect(page.getByTestId('completeness')).toContainText('At least one account')

  // Earnings: FRA estimate and a pasted record.
  await section(page, 'Earnings history').click()
  await page.getByLabel('SSA statement FRA estimate (monthly)').fill('3,150')
  await page.getByLabel('SSA statement FRA estimate (monthly)').press('Enter')
  await page.getByRole('button', { name: 'Add row' }).first().click()
  const grid = page.getByRole('grid', { name: 'Earnings record' })
  await grid.focus()
  await grid.evaluate((el) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', '2022\t$147,000\n2023\t$160,200\n')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await expect(grid).toContainText('$160,200')

  // Accounts.
  await section(page, 'Accounts in the plan').click()
  await page.getByRole('button', { name: 'Add row' }).first().click()
  const accounts = page.getByRole('grid', { name: 'Planned accounts' })
  await accounts.focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.type('650k')
  await page.keyboard.press('Enter')
  await expect(accounts).toContainText('$650,000')

  // Spending: no budget yet, so this scenario sets its Needs itself, and adds travel as a spending change (P15.10).
  await section(page, 'Spending').click()
  await expect(page.getByTestId('no-budget')).toContainText('There’s no budget for 2027')
  await page.getByRole('button', { name: 'Override needs in this scenario' }).click()
  await page.getByLabel('Needs', { exact: true }).fill('72000')
  await page.getByLabel('Needs', { exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Add row' }).first().click()
  const changes = page.getByRole('grid', { name: 'Spending changes' })
  await changes.focus()
  await page.keyboard.type('Travel')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  await page.keyboard.type('15000')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('spending-timeline')).toContainText('Travel (Needs, +$15,000 a year)')
  // Nothing left to enter: the checklist hides.
  await expect(page.getByTestId('completeness')).toHaveCount(0)

  type Saved = {
    household: { people: { person1: { ss: { fraEstimateMonthly?: number }; earnings?: { amount: number }[] } } }
    scenarios: {
      accounts: { balance: number }[]
      expenses: { override?: Record<string, number> }
      spendingChanges?: { label: string; annual: number }[]
    }[]
  }
  await expect
    .poll(async () =>
      ((await storedPlan(page)) as Saved).scenarios[0]?.spendingChanges?.map((e) => [e.label, e.annual]),
    )
    .toEqual([['Travel', 15_000]])
  const saved = (await storedPlan(page)) as Saved
  expect(saved.household.people.person1.ss.fraEstimateMonthly).toBe(3150)
  expect(JSON.stringify(saved.household)).toContain('"amount":160200')
  expect(saved.scenarios[0]!.accounts.map((a) => a.balance)).toEqual([650000])
  expect(saved.scenarios[0]!.expenses.override).toEqual({ essential: 72000 })
})

test('undo and redo with the keyboard', async ({ page }) => {
  await openFull(page)
  await section(page, 'Spending').click()
  await page.getByLabel('Survivor spending fraction').fill('60%')
  await page.getByLabel('Survivor spending fraction').press('Enter')
  await page.locator('main').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect(page.getByLabel('Survivor spending fraction')).toHaveValue('75%')
  await page.keyboard.press('Control+Shift+z')
  await expect(page.getByLabel('Survivor spending fraction')).toHaveValue('60%')
})

test('undo on a ledger item undoes the ledger, not the plan', async ({ page }) => {
  await openFull(page)
  await section(page, 'Accounts and categories').click()
  await page.getByRole('button', { name: 'New category' }).click()
  await page.getByLabel('New category').fill('Brokerage')
  await page.getByLabel('New category').press('Enter')
  const tree = page.getByRole('list', { name: /accounts and categories$/ })
  await expect(tree.getByRole('listitem', { name: 'Brokerage', exact: true })).toBeVisible()
  await page.locator('main').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect(tree.getByRole('listitem', { name: 'Brokerage', exact: true })).toHaveCount(0)
})

test('M3 panels: add an inheritance with real estate, an annuity, and a home sale', async ({ page }) => {
  const minimal = readFileSync(new URL('../fixtures/minimal.yaml', import.meta.url), 'utf8')
  await installFsaMock(page)
  await openPlan(page, minimal, { at: '/setup/family' })

  await section(page, 'Inheritances').click()
  // Inheritances are off until turned on [FR-RET-5].
  await page.getByTestId('life-stage').getByRole('button', { name: 'Turn on' }).click()
  await page.getByRole('button', { name: 'Add row' }).first().click()
  const grid = page.getByRole('grid', { name: 'Inheritances' })
  await grid.focus()
  await page.keyboard.type("Mother's estate")
  await page.keyboard.press('Enter')
  await expect(grid).toContainText("Mother's estate")
  await page.getByRole('button', { name: 'Add row' }).nth(1).click()
  await expect(page.getByRole('grid', { name: 'Inherited real estate' })).toContainText('Property')

  await section(page, 'Other income').click()
  await page.getByRole('button', { name: 'Add row' }).first().click()
  await expect(page.getByRole('grid', { name: 'Planned pensions and annuities' })).toContainText('Annuity')

  // The ledger has no home, so Home says where it's entered instead of offering one (P15.11, Q1).
  await section(page, 'Home').click()
  await expect(page.getByTestId('no-home')).toContainText('The ledger has no home')
  await expect(page.getByLabel('We own a home')).toHaveCount(0)

  // The plan is written back to the file shortly after each edit.
  await expect.poll(async () => JSON.stringify(await storedPlan(page))).toContain('"label":"Annuity"')
  const saved = JSON.stringify(await storedPlan(page))
  expect(saved).toContain('"label":"Mother\'s estate"')
  expect(saved).toContain('"label":"Property"')
  expect(saved).toContain('"label":"Annuity"')
})

test('the ledger items and File settings are marked until they have what they need', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await setPickers(page, {})
  await openPage(page, 'Setup', 'File settings')
  const nav = page.getByRole('navigation', { name: 'Setup sections' })
  // A new file has the starter accounts, but no vendors, no paycheck template and no backup folder.
  await expect(nav.getByRole('link', { name: 'Accounts and categories', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Vendors (incomplete)' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Paychecks (incomplete)' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'File settings (incomplete)' })).toBeVisible()
  await page.getByRole('button', { name: 'Choose backup folder…' }).click()
  await expect(nav.getByRole('link', { name: 'File settings', exact: true })).toBeVisible()
})
