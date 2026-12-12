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
  await expect(charts.getByRole('table').getByRole('columnheader', { name: /Deferred annuity/ })).toBeVisible()
})
