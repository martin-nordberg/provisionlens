import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { id } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { store } from './plensHelpers.ts'

// P15.8 [FR-BUD-24, Q12, FR-GOAL-1]: a budget line into a goal's funding account is the goal's year-1 saving, the same
// number in the budget and the plan; a goal that spends in a year is offered to that year's budget as a line linked
// to it.

async function trySample(page: Page, title: string) {
  await page.goto('/?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: title })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

type Acct = { id: string; name: string; acctType: string }
type Bdgt = { id: string; year: number }

test('a budget line into a goal’s account is its saving; a goal spending next year is offered to that budget', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await installFsaMock(page)
  await trySample(page, 'Jordan and Casey: a young family')
  const accounts = await store<Acct[]>(page, 'query', 'accounts', 'findAccountsAll')
  const budgets = await store<Bdgt[]>(page, 'query', 'budgets', 'findBudgetsAll')
  const savings = accounts.find((a) => a.name === 'Savings')!
  const year1 = Math.max(...budgets.map((b) => b.year))
  const budget = budgets.find((b) => b.year === year1)!
  // Year 1's budget sets aside $400 a month into Savings.
  await store(page, 'command', 'budgetLines', 'createBudgetLine', {
    id: id('bdln', 'goalsavings'),
    bdgtId: budget.id,
    acctId: savings.id,
    description: 'To savings',
    pattern: {
      kind: 'recurring',
      amount: 40_000,
      frequency: { unit: 'month', every: 1, day: 5 },
      anchor: `${year1}-01-05`,
    },
  })

  // A goal funded from Savings saves from the budget: $4,800 a year, the line's year.
  await openPage(page, 'Goals')
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Kind').selectOption({ label: 'Major purchase or event' })
  await add.getByLabel('Name').fill('New car')
  await add.getByLabel('Name').press('Tab')
  await add.getByLabel('Date').fill(`${year1 + 1}-06`)
  await add.getByLabel('Date').press('Tab')
  await add.getByLabel('Funded from').selectOption({ label: 'Savings' })
  await add.getByRole('button', { name: 'Add goal' }).click()
  await page.getByRole('region', { name: 'Goal timeline' }).getByRole('link', { name: 'New car', exact: true }).click()
  await expect(page.getByLabel('Saving while working')).toHaveValue('budget')
  const progress = page.getByTestId('goal-progress')
  await expect(progress).toContainText(`The ${year1} budget saves for it: To savings $4,800.00`)
  await expect(page.locator('[data-ledger-value="ledger"]').filter({ hasText: 'Per year' })).toContainText('$4,800')
  await expect(progress).toContainText('This year:')

  // The year after's budget offers the goal as a one-time line linked to it.
  await page.evaluate((y) => window.location.assign(`#/next-year?year=${y}`), year1 + 1)
  const offer = page.getByTestId('goal-offer').filter({ hasText: 'New car' })
  await expect(offer).toContainText('in June')
  await page.getByRole('button', { name: `Start the ${year1 + 1} budget` }).click()
  const lines = await store<{ description: string; goalId?: string; pattern: { kind: string } }[]>(
    page,
    'query',
    'budgetLines',
    'findBudgetLinesAll',
  )
  await expect
    .poll(async () =>
      (await store<typeof lines>(page, 'query', 'budgetLines', 'findBudgetLinesAll')).filter(
        (l) => l.description === 'New car',
      ),
    )
    .toEqual([
      expect.objectContaining({ pattern: expect.objectContaining({ kind: 'one-time' }), goalId: expect.any(String) }),
    ])
})
