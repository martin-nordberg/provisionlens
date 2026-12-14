import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { id } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { store } from './plensHelpers.ts'

// P17 [FR-RET-10, FR-RET-11, FR-RET-12]: annuities in the near-retirement sample (Chris and Pat).

const ASSETS = 'actgassets000000000000000000'
const NET_WORTH = 'acctnetworth0000000000000000'

async function trySample(page: Page) {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: 'Chris and Pat: near retirement' })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

/** A deferred annuity account with its basis, and an opening balance before the plan's base date. */
async function addDeferredAnnuity(page: Page, key: string, name: string, cents: number, basisCents: number) {
  const c = (entity: string, method: string, input: object) => store(page, 'command', entity, method, input)
  await c('accountCategories', 'createAccountCategory', {
    id: id('actg', key),
    parentCtgId: ASSETS,
    acctType: 'ASSET',
    name: `${name} category`,
  })
  await c('accounts', 'createAccount', {
    id: id('acct', key),
    parentCtgId: id('actg', key),
    acctType: 'ASSET',
    name,
    role: 'deferred-annuity',
    roleAttrs: { owner: 'person1', basis: basisCents, fee: 0.01 },
  })
  await c('transactions', 'createTransaction', {
    id: id('trxn', key),
    date: '2026-06-01',
    description: 'Opening balance',
    entries: [
      { acctId: id('acct', key), debit: cents, credit: 0 },
      { acctId: NET_WORTH, debit: 0, credit: cents },
    ],
  })
}

test('a deferred annuity is in Accounts in the plan with its basis, and in the balance fan by account', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await trySample(page)
  await addDeferredAnnuity(page, 'fidelityannuity', 'Fidelity annuity', 20_000_000, 12_000_000)

  await openPage(page, 'Setup', 'Accounts in the plan')
  const grid = page.getByRole('grid', { name: 'Accounts from the ledger' })
  const row = grid.getByRole('row').filter({ hasText: 'Fidelity annuity' })
  await expect(row).toContainText('Deferred annuity')
  await expect(row).toContainText('$120,000')

  await openPage(page, 'Retiring Years', 'Console')
  await expect(page.getByTestId('recommendation')).toContainText('Claim at', { timeout: 60_000 })
  const charts = page.getByRole('region', { name: 'Charts' })
  await charts.getByRole('tab', { name: 'Balance fan' }).click()
  await charts.getByRole('radio', { name: 'By account' }).click()
  await expect(charts.getByRole('figure', { name: /Median balance by account/ })).toBeVisible({ timeout: 60_000 })
  await charts.getByRole('radio', { name: 'Table' }).click()
  // The sample's variable annuity and the one added.
  await expect(charts.getByRole('table').getByRole('columnheader', { name: /Deferred annuity/ })).toHaveCount(2)
})

const INCOME = 'actgincome000000000000000000'

/** An Annuity income account paid for by an account, with its quote's payment from 2030. */
async function addLinkedAnnuity(page: Page, funder: string, extra: object = {}) {
  const c = (entity: string, method: string, input: object) => store(page, 'command', entity, method, input)
  await c('accountCategories', 'createAccountCategory', {
    id: id('actg', 'annuityincome'),
    parentCtgId: INCOME,
    acctType: 'INCOME',
    name: 'Annuity income',
  })
  await c('accounts', 'createAccount', {
    id: id('acct', 'incomeannuity'),
    parentCtgId: id('actg', 'annuityincome'),
    acctType: 'INCOME',
    name: 'Income annuity',
    role: 'annuity',
    roleAttrs: {
      owner: 'person1',
      monthly: 100_000,
      startDate: '2030-01-01',
      nonQualified: true,
      exclusionRatio: 0.4,
      fundedBy: id('acct', funder),
      ...extra,
    },
  })
}

/** A year's cell in Results' year table, as a number (dashes and blanks are 0). */
async function cell(page: Page, year: number, header: string): Promise<number> {
  const grid = page.getByRole('grid', { name: 'Year-by-year results' })
  const headers = await grid.getByRole('columnheader').allTextContents()
  const col = headers.findIndex((h) => h.trim() === header)
  expect(col, `column ${header} in ${headers.join(' | ')}`).toBeGreaterThanOrEqual(0)
  const row = grid.getByRole('row').filter({ has: page.getByRole('gridcell', { name: String(year), exact: true }) })
  const text = (await row.first().getByRole('gridcell').nth(col).textContent()) ?? ''
  const n = Number(text.replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

test('an annuity paid for by a deferred annuity: the balance moves to income in the same year, counted once', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await trySample(page)
  await addDeferredAnnuity(page, 'fidelityannuity', 'Fidelity annuity', 20_000_000, 12_000_000)
  await addLinkedAnnuity(page, 'fidelityannuity')

  await openPage(page, 'Setup', 'Other income')
  await expect(page.getByTestId('paid-for-by').filter({ hasText: 'Fidelity' })).toContainText(
    'Paid for by Fidelity annuity (the whole balance)',
  )
  await openPage(page, 'Setup', 'Accounts in the plan')
  await expect(page.getByRole('list', { name: 'Accounts that pay for annuities' })).toContainText(
    'Fidelity annuity pays for Income annuity: its whole balance leaves it in 2030-01.',
  )

  await openPage(page, 'Retiring Years', 'Results')
  const grid = page.getByRole('grid', { name: 'Year-by-year results' })
  await expect(grid).toContainText('2030', { timeout: 60_000 })
  await page.getByRole('radio', { name: 'Nominal $' }).click()
  const annuity = 'Deferred annuity (Person 1)'
  expect(await cell(page, 2029, annuity)).toBeGreaterThan(190_000)
  expect(await cell(page, 2030, annuity)).toBe(0)
  // Income starts the same year: twelve payments of $1,000 more than the year before.
  expect((await cell(page, 2030, 'Other income')) - (await cell(page, 2029, 'Other income'))).toBeGreaterThanOrEqual(
    12_000,
  )
  // Counted once: the money left savings when it became income, so liquid savings fall that year despite the other
  // accounts' growth (counted twice, they'd have grown).
  const liquid29 = await cell(page, 2029, 'Total liquid')
  const liquid30 = await cell(page, 2030, 'Total liquid')
  expect(liquid29 - liquid30).toBeGreaterThan(50_000)
})

test('an annuity decision: the Console compares keeping the account with its quotes; choosing writes the account', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await trySample(page)
  await addDeferredAnnuity(page, 'fidelityannuity', 'Fidelity annuity', 20_000_000, 12_000_000)
  await addLinkedAnnuity(page, 'fidelityannuity', {
    choice: {
      options: [
        { kind: 'keep' },
        { kind: 'annuity', monthly: 110_000, startDate: '2030-01-01', survivorPercent: 0, quotePremium: 20_000_000 },
        { kind: 'annuity', monthly: 95_000, startDate: '2030-01-01', survivorPercent: 1, quotePremium: 20_000_000 },
      ],
    },
  })

  await openPage(page, 'Setup', 'Other income')
  const editor = page.getByTestId('pension-choice').filter({ hasText: 'Income annuity: a pending choice.' })
  await expect(editor.getByLabel('Income annuity, option 1: kind')).toHaveValue('keep')
  await expect(editor.getByLabel('Income annuity, option 2: quote’s premium')).toBeVisible()

  await openPage(page, 'Retiring Years', 'Console')
  const decision = page.getByRole('region', { name: 'Annuity decision: Income annuity', exact: true })
  await expect(decision.getByTestId('pension-recommendation')).toContainText(/Income annuity: (keep|take)/, {
    timeout: 150_000,
  })
  await expect(decision.locator('tbody tr')).toHaveCount(3)
  await expect(decision).toContainText('quote for $200k')
  await expect(decision.getByTestId('pension-explanation')).toContainText('pays back the $200k it uses')

  // Choose single life: the payout and premium go to the account and the choice is gone.
  await decision.getByRole('button', { name: 'Choose single life for Income annuity' }).click()
  await expect(page.getByRole('region', { name: 'Annuity decision: Income annuity', exact: true })).toHaveCount(0, {
    timeout: 60_000,
  })
  await openPage(page, 'Setup', 'Other income')
  await expect(page.getByTestId('pension-choice').filter({ hasText: 'Income annuity:' })).toHaveCount(0)
  await expect(page.getByTestId('paid-for-by').filter({ hasText: 'Fidelity' })).toContainText(
    'Paid for by Fidelity annuity',
  )
})

test('the near-retirement sample has a variable annuity in the plan, its choice on the Console, and help', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await trySample(page)
  await openPage(page, 'Setup', 'Accounts in the plan')
  const grid = page.getByRole('grid', { name: 'Accounts from the ledger' })
  await expect(grid.getByRole('row').filter({ hasText: 'Variable annuity (Chris)' })).toContainText('Deferred annuity')
  await page.getByRole('button', { name: 'Help for this page' }).click()
  await expect(page.getByTestId('help-panel').getByRole('link', { name: 'Plan an annuity' })).toBeVisible()
  await page.getByRole('button', { name: 'Close help' }).click()

  await openPage(page, 'Retiring Years', 'Console')
  const decision = page.getByRole('region', { name: 'Annuity decision: Income annuity (Chris)' })
  await expect(decision.getByTestId('pension-recommendation')).toContainText('Income annuity (Chris):', {
    timeout: 150_000,
  })
  await expect(decision.locator('tbody tr')).toHaveCount(3)
  await expect(decision.getByTestId('pension-explanation')).toContainText('pays back the $150k it uses')
  await page.getByRole('button', { name: 'Help for this page' }).click()
  await expect(page.getByTestId('help-panel').getByRole('link', { name: 'Plan an annuity' })).toBeVisible()
})

test('an account whose role changes from IRA to deferred annuity follows it in Accounts in the plan', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await trySample(page)
  // An IRA, and the scenario's entry for it, stored while it was one (as a plan converted from ssmodel has).
  await addDeferredAnnuity(page, 'oldira', 'Old IRA', 5_000_000, 0)
  const acctId = id('acct', 'oldira')
  await store(page, 'command', 'accounts', 'patchAccount', {
    id: acctId,
    role: 'traditional-ira',
    roleAttrs: { owner: 'person1' },
  })
  await page.evaluate(async (acctId) => {
    const w = window as unknown as {
      provisionlensStore: { request(command: string, req: unknown): Promise<{ doc: unknown } | null> }
      provisionlensLoadPlan(): Promise<boolean>
    }
    const doc = (await w.provisionlensStore.request('planGet', {}))!.doc as {
      scenarios: { accounts: object[] }[]
    }
    for (const s of doc.scenarios)
      s.accounts.push({
        type: 'traditional_ira',
        owner: 'person1',
        ledgerAcctId: acctId,
        return: { preset: 'aggressive' },
        fee: 0.004,
      })
    await w.provisionlensStore.request('planPut', { doc })
    await w.provisionlensLoadPlan()
  }, acctId)

  await openPage(page, 'Setup', 'Accounts in the plan')
  const row = page
    .getByRole('grid', { name: 'Accounts from the ledger' })
    .getByRole('row')
    .filter({ hasText: 'Old IRA' })
  await expect(row).toContainText('Traditional IRA')
  const changes = page.getByRole('list', { name: 'Accounts whose role changed' })
  await expect(changes).toHaveCount(0)

  // The role changes in the ledger: the plan follows at once.
  await store(page, 'command', 'accounts', 'patchAccount', {
    id: acctId,
    role: 'deferred-annuity',
    roleAttrs: { owner: 'person1', basis: 3_000_000 },
  })
  await expect(row).toContainText('Deferred annuity')
  await expect(row).toContainText('$30,000')
  await expect(changes).toContainText(
    'Old IRA: its role changed in the ledger, so the plan now treats it as Deferred annuity, not Traditional IRA.',
  )
  await changes.getByRole('button', { name: 'Save in its new kind' }).click()
  await expect(changes).toHaveCount(0)
  await expect(row).toContainText('Deferred annuity')
})

test('an account can be left out of a scenario and included again', async ({ page }) => {
  test.setTimeout(120_000)
  await trySample(page)
  await addDeferredAnnuity(page, 'leftout', 'Spare annuity', 5_000_000, 1_000_000)
  await openPage(page, 'Setup', 'Accounts in the plan')
  const row = page
    .getByRole('grid', { name: 'Accounts from the ledger' })
    .getByRole('row')
    .filter({ hasText: 'Spare annuity' })
  const inPlan = row.getByRole('gridcell').nth(1)
  await expect(inPlan).toHaveText('Yes')
  // Clicking a yes-or-no cell turns it over.
  await inPlan.click()
  await expect(inPlan).toHaveText('No')
  const entry = async () => {
    const doc = await page.evaluate(async () => {
      const w = window as unknown as {
        provisionlensStore: { request(c: string, r: unknown): Promise<{ doc: unknown } | null> }
      }
      return (await w.provisionlensStore.request('planGet', {}))!.doc as {
        scenarios: { accounts: { ledgerAcctId?: string; included?: boolean }[] }[]
      }
    })
    return doc.scenarios[0]!.accounts.find((a) => a.ledgerAcctId === id('acct', 'leftout'))
  }
  await expect.poll(entry).toMatchObject({ included: false })
  await inPlan.click()
  await expect(inPlan).toHaveText('Yes')
  await expect.poll(async () => (await entry())?.included).toBeUndefined()
})
