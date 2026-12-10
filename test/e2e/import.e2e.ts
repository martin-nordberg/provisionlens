import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { ids, seed, seedTransactions } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, store } from './plensHelpers.ts'
import { untippedLabels } from './tipsCheck.ts'

// FR-IMP-1, FR-IMP-2, FR-IMP-3, FR-IMP-4, FR-IMP-5, FR-LED-10: a synthetic bank CSV into Checking, through a saved mapping.

const csv = (lines: string[]) => Buffer.from(['Date,Description,Amount', ...lines].join('\r\n'))
const good = csv([
  '01/05/2026,CORNER GROCER #12,-50.00', // already in Checking: a possible duplicate
  '01/10/2026,COFFEE SHOP,-4.50',
  '01/15/2026,ACME PAYROLL,2587.50', // the paycheck template's net pay
  '01/20/2026,REFUND,12.00',
])

async function chooseFile(page: Page, name: string, buffer: Buffer) {
  await page.getByLabel('Bank file').setInputFiles({ name, mimeType: 'text/csv', buffer })
}

test('import a bank CSV: errors by line, duplicates skipped, a paycheck recognized, the mapping saved', async ({
  page,
}) => {
  await installFsaMock(page)
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await seed(page)
  await seedTransactions(page)
  const patch = (id: string, input: object) => store(page, 'command', 'accounts', 'patchAccount', { id, ...input })
  await patch(ids.checking, { role: 'checking', roleAttrs: {} })
  const paycheck = {
    gross: 300_000,
    deposit: ids.checking,
    deductions: [{ acctId: ids.federal, amount: 41_250 }],
    employer: [],
  }
  await patch(ids.salary, { role: 'wages', roleAttrs: { owner: 'person1', employer: 'Acme', paycheck } })

  // An import rule [FR-IMP-3]: "COFFEE SHOP" means the vendor Bean Counter, whose default account is Groceries.
  await store(page, 'command', 'vendors', 'createVendor', {
    id: 'vndrbeancounter0000000000000',
    name: 'Bean Counter',
    defaultAcctId: ids.groceries,
    matchPatterns: ['COFFEE SHOP'],
  })

  await openPage(page, 'Past', 'Import')
  await page.getByLabel('Account').selectOption({ label: 'Checking (Checking)' })

  // A bad file: every bad line is named, and nothing can be imported.
  await chooseFile(
    page,
    'bad.csv',
    csv(['01/05/2026,Fine,-1.00', '13/45/2026,Bad date,-2.00', '01/07/2026,No amount,']),
  )
  const errors = page.getByRole('region', { name: 'Import errors' })
  await expect(errors.getByRole('listitem')).toHaveText([
    'Line 3: “13/45/2026” isn’t a date in the chosen format',
    'Line 4: “” isn’t an amount',
  ])
  await expect(page.getByRole('button', { name: /^Import \d/ })).toHaveCount(0)

  // The real file, with the mapping saved for next time.
  await chooseFile(page, 'january.csv', good)
  await page.getByLabel('Save as').fill('First Bank')
  await page.getByRole('button', { name: 'Save mapping' }).click()
  await page.getByLabel('Money out to').selectOption({ label: 'Groceries' })
  await page.getByLabel('Money in from').selectOption({ label: 'Salary (Wages and salary)' })
  expect(await untippedLabels(page)).toEqual([])
  await expect(page.getByTestId('import-summary')).toHaveText('4 in the file, 1 possible duplicate')
  const table = page.getByRole('table', { name: 'Transactions to import' })
  await expect(table.locator('tr[data-line="2"]')).toHaveAttribute('data-plan', 'skip')
  await expect(table.locator('tr[data-line="4"]')).toHaveAttribute('data-plan', 'paycheck')
  await expect(table.locator('tr[data-line="4"]')).toContainText('Paycheck from Acme')
  await expect(table.locator('tr[data-line="3"]').getByTestId('categorized-by')).toHaveText('Bean Counter, by rule')
  await expect(table.locator('tr[data-line="5"]').getByTestId('categorized-by')).toHaveText(
    'Uncategorized · Needs review',
  )
  await page.getByRole('button', { name: 'Import 3 transactions' }).click()
  await expect(page.getByText('Imported 3 transactions into Checking')).toBeVisible()

  // In the register: the paycheck as a split, the rest flagged for review, on the bank's date.
  await page.evaluate((acct) => {
    location.hash = `#/past/register/${acct}`
  }, ids.checking)
  await expect(page.getByRole('row').filter({ hasText: 'ACME PAYROLL' })).toContainText('Split')
  await expect(page.getByRole('row').filter({ hasText: 'Bean Counter' })).toContainText('4.50')
  await expect(page.getByRole('row').filter({ hasText: 'CORNER GROCER #12' })).toHaveCount(0)

  // Undo takes back the whole import at once.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Bean Counter' })).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'ACME PAYROLL' })).toHaveCount(0)

  // Next month, the saved mapping comes back for the account.
  await openPage(page, 'Past', 'Import')
  await page.getByLabel('Account').selectOption({ label: 'Checking (Checking)' })
  await expect(page.getByLabel('Column mapping')).toHaveValue('First Bank')
})

test('import an OFX file; importing it again finds every transaction as a duplicate', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await seed(page)
  const ofx = readFileSync(new URL('../fixtures/ofx/bank.ofx', import.meta.url).pathname)
  await openPage(page, 'Past', 'Import')
  await page.getByLabel('Account').selectOption({ label: 'Checking' })
  await chooseFile(page, 'statement.ofx', ofx)
  // OFX needs no column mapping.
  await expect(page.getByLabel('Column mapping')).toHaveCount(0)
  await page.getByLabel('Money out to').selectOption({ label: 'Groceries' })
  await page.getByLabel('Money in from').selectOption({ label: 'Salary' })
  await expect(page.getByTestId('import-summary')).toHaveText('4 in the file')
  await page.getByRole('button', { name: 'Import 4 transactions' }).click()
  await expect(page.getByText('Imported 4 transactions into Checking')).toBeVisible()

  await chooseFile(page, 'statement again.ofx', ofx)
  await expect(page.getByTestId('import-summary')).toHaveText('4 in the file, 4 possible duplicates')
  await expect(page.getByRole('button', { name: 'Import 0 transactions' })).toBeDisabled()
})

test('a check entered before it cleared moves to the bank’s date, and the statement’s balance check agrees', async ({
  page,
}) => {
  // FR-IMP-2, FR-IMP-4, D: OQ-LED-10.
  await installFsaMock(page)
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await seed(page)
  await seedTransactions(page) // Checking: $3,000.00 on Jan 1, less $50.00 on Jan 5
  await store(page, 'command', 'transactions', 'createTransaction', {
    id: 'trxnrentcheck000000000000000',
    date: '2026-01-28',
    code: '1043',
    description: 'Rent check',
    entries: [
      { acctId: ids.groceries, debit: 80000 },
      { acctId: ids.checking, credit: 80000 },
    ],
  })
  // January's statement: the check hadn't cleared, so the bank shows $2,950.00 on Jan 31.
  await store(page, 'command', 'balanceAssertions', 'createBalanceAssertion', {
    id: 'asrtjanuary00000000000000000',
    acctId: ids.checking,
    assertionDate: '2026-01-31',
    balance: 295000,
  })
  type Status = { date: string; stated: number; balance: number }
  const disagreement = async () =>
    (await store<Status[]>(page, 'query', 'reports', 'assertionStatuses')).map((s) => s.stated - s.balance)
  expect(await disagreement()).toEqual([80000])

  // February's file: the check cleared on Feb 3.
  await openPage(page, 'Past', 'Import')
  await page.getByLabel('Account').selectOption({ label: 'Checking' })
  await chooseFile(
    page,
    'february.csv',
    Buffer.from('Date,Description,Amount,Check\r\n02/03/2026,CHECK 1043,-800.00,1043'),
  )
  await page.getByLabel('Check number').selectOption({ index: 4 })
  await expect(page.getByTestId('import-summary')).toHaveText('1 in the file, 1 possible duplicate')
  const table = page.getByRole('table', { name: 'Transactions to import' })
  await expect(table.getByTestId('date-move')).toContainText('Moves from Jan 28, 2026 to Feb 3, 2026.')
  await page.getByRole('button', { name: 'Import 0 transactions, move 1 date' }).click()
  await expect(page.getByText('Imported 0 transactions into Checking and moved 1 to the bank’s date')).toBeVisible()
  expect(await disagreement()).toEqual([0])

  // In the register the check is on Feb 3; Undo puts it back on the date it was written.
  await page.evaluate((acct) => {
    location.hash = `#/past/register/${acct}`
  }, ids.checking)
  await expect(page.getByRole('row').filter({ hasText: 'Rent check' })).toContainText('Feb 3, 2026')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(disagreement).toEqual([80000])
})
