// A small synthetic household ledger for the report tests [NFR-TEST-16], shared by the unit tests (through a store
// session) and the e2e tests (through the store worker). Every report's expected totals are worked out by hand in
// the tests from the transactions listed here. All creates, so it can go in one batch.
//
// 2025: opening balances, one paycheck, groceries, a church gift.
// 2026 (Jan–Apr): two paychecks with 401(k) and employer match, groceries on the card and from checking, a card
// payment, a mortgage payment, giving (deductible and not), a brokerage contribution, dividends, revaluations of
// the brokerage account and the house, property tax, an HSA contribution and a medical bill paid from the HSA.

/** A CUID2-shaped id: prefix plus 24 lowercase letters or digits. */
export const rid = (prefix: string, name: string) =>
  `${prefix}${name
    .replace(/[^a-z0-9]/g, '')
    .padEnd(24, '0')
    .slice(0, 24)}`

const roots = {
  ASSET: 'actgassets000000000000000000',
  LIABILITY: 'actgliabilities0000000000000',
  INCOME: 'actgincome000000000000000000',
  EXPENSE: 'actgexpenses0000000000000000',
} as const
export const netWorth = 'acctnetworth0000000000000000'

type Type = keyof typeof roots
export interface Command {
  entity: string
  method: string
  input: Record<string, unknown>
}

const commands: Command[] = []
const ctg = (name: string, acctType: Type, parent?: string) =>
  commands.push({
    entity: 'accountCategories',
    method: 'createAccountCategory',
    input: { id: rid('actg', name), parentCtgId: parent ? rid('actg', parent) : roots[acctType], acctType, name },
  })
const acct = (key: string, name: string, acctType: Type, parent: string, role: string, roleAttrs = {}) =>
  commands.push({
    entity: 'accounts',
    method: 'createAccount',
    input: { id: rid('acct', key), parentCtgId: rid('actg', parent), acctType, name, role, roleAttrs },
  })
const vendor = (key: string, name: string, defaultAcct?: string) =>
  commands.push({
    entity: 'vendors',
    method: 'createVendor',
    input: { id: rid('vndr', key), name, ...(defaultAcct ? { defaultAcctId: rid('acct', defaultAcct) } : {}) },
  })

ctg('Bank', 'ASSET')
ctg('Investments', 'ASSET')
ctg('Property', 'ASSET')
ctg('Cards', 'LIABILITY')
ctg('Loans', 'LIABILITY')
ctg('Work', 'INCOME')
ctg('Investment income', 'INCOME')
ctg('Food', 'EXPENSE')
ctg('Taxes', 'EXPENSE')
ctg('Housing', 'EXPENSE')
ctg('Giving', 'EXPENSE')
ctg('Health', 'EXPENSE')

acct('checking', 'Checking', 'ASSET', 'Bank', 'checking')
acct('brokerage', 'Brokerage', 'ASSET', 'Investments', 'taxable-brokerage')
acct('k401', '401k', 'ASSET', 'Investments', 'traditional-employer-plan')
acct('hsa', 'HSA', 'ASSET', 'Investments', 'hsa')
acct('house', 'House', 'ASSET', 'Property', 'primary-home')
acct('visa', 'Visa', 'LIABILITY', 'Cards', 'credit-card')
acct('mortgage', 'Mortgage', 'LIABILITY', 'Loans', 'mortgage')
acct('salary', 'Salary', 'INCOME', 'Work', 'wages')
acct('match', 'Employer match', 'INCOME', 'Work', 'employer-contributions')
acct('interest', 'Interest', 'INCOME', 'Investment income', 'interest')
acct('dividends', 'Dividends', 'INCOME', 'Investment income', 'dividends')
acct('groceries', 'Groceries', 'EXPENSE', 'Food', 'essential-living')
acct('dining', 'Dining', 'EXPENSE', 'Food', 'discretionary')
acct('federal', 'Federal', 'EXPENSE', 'Taxes', 'federal-income-tax')
acct('proptax', 'Property tax', 'EXPENSE', 'Taxes', 'property-tax')
acct('mortint', 'Mortgage interest', 'EXPENSE', 'Housing', 'mortgage-interest', { loan: rid('acct', 'mortgage') })
acct('church', 'Church', 'EXPENSE', 'Giving', 'charitable-giving')
acct('gifts', 'Gifts', 'EXPENSE', 'Giving', 'gifts-to-people')
acct('medical', 'Medical', 'EXPENSE', 'Health', 'medical-out-of-pocket')

vendor('grocer', 'Corner Grocer', 'groceries')
vendor('church', 'First Church', 'church')
vendor('bistro', 'Bistro', 'dining')
vendor('bank', 'Bank of Home')

let n = 0
/** Entries as [account key, debit, credit]; "networth" is Net Worth. */
const txn = (
  postDate: string,
  description: string,
  entries: [string, number, number][],
  extra: { vendor?: string; cleared?: string | false; review?: boolean } = {},
) =>
  commands.push({
    entity: 'transactions',
    method: 'createTransaction',
    input: {
      id: rid('trxn', `t${String(n++).padStart(2, '0')}`),
      postDate,
      // Cleared the same day unless said otherwise.
      ...(extra.cleared === false ? {} : { clearedDate: extra.cleared ?? postDate }),
      description,
      ...(extra.vendor ? { vndrId: rid('vndr', extra.vendor) } : {}),
      ...(extra.review ? { needsReview: true } : {}),
      entries: entries.map(([a, debit, credit]) => ({
        acctId: a === 'networth' ? netWorth : rid('acct', a),
        debit,
        credit,
      })),
    },
  })

const paycheck = (date: string) =>
  txn(date, 'Paycheck', [
    ['salary', 0, 400000],
    ['federal', 80000, 0],
    ['k401', 40000, 0],
    ['checking', 280000, 0],
    ['k401', 20000, 0],
    ['match', 0, 20000],
  ])

// 2025
txn('2025-01-01', 'Opening balances', [
  ['checking', 100000, 0],
  ['house', 30000000, 0],
  ['mortgage', 0, 20000000],
  ['networth', 0, 10100000],
])
paycheck('2025-06-15')
txn(
  '2025-07-01',
  'Groceries',
  [
    ['groceries', 10000, 0],
    ['checking', 0, 10000],
  ],
  { vendor: 'grocer' },
)
txn(
  '2025-12-24',
  'Christmas offering',
  [
    ['church', 50000, 0],
    ['checking', 0, 50000],
  ],
  { vendor: 'church' },
)
// 2026
paycheck('2026-01-15')
txn(
  '2026-01-20',
  'Groceries',
  [
    ['groceries', 12000, 0],
    ['visa', 0, 12000],
  ],
  { vendor: 'grocer' },
)
txn(
  '2026-02-01',
  'Mortgage payment',
  [
    ['mortgage', 100000, 0],
    ['mortint', 80000, 0],
    ['checking', 0, 180000],
  ],
  {
    vendor: 'bank',
  },
)
txn(
  '2026-02-03',
  'Dinner',
  [
    ['dining', 4500, 0],
    ['visa', 0, 4500],
  ],
  { vendor: 'bistro' },
)
txn('2026-02-10', 'Card payment', [
  ['visa', 12000, 0],
  ['checking', 0, 12000],
])
paycheck('2026-02-15')
txn(
  '2026-03-01',
  'Offering',
  [
    ['church', 30000, 0],
    ['checking', 0, 30000],
  ],
  { vendor: 'church' },
)
txn('2026-03-05', 'Birthday gift', [
  ['gifts', 5000, 0],
  ['checking', 0, 5000],
])
txn('2026-03-10', 'To brokerage', [
  ['brokerage', 100000, 0],
  ['checking', 0, 100000],
])
txn('2026-03-20', 'Dividends', [
  ['brokerage', 1500, 0],
  ['dividends', 0, 1500],
])
txn('2026-03-31', 'Market value', [
  ['brokerage', 2500, 0],
  ['networth', 0, 2500],
])
txn('2026-03-31', 'Home value', [
  ['house', 500000, 0],
  ['networth', 0, 500000],
])
txn(
  '2026-04-02',
  'Groceries',
  [
    ['groceries', 8000, 0],
    ['checking', 0, 8000],
  ],
  {
    vendor: 'grocer',
    cleared: false,
    review: true,
  },
)
txn(
  '2026-04-10',
  'Property tax',
  [
    ['proptax', 120000, 0],
    ['checking', 0, 120000],
  ],
  { cleared: false },
)
txn('2026-04-12', 'HSA contribution', [
  ['hsa', 20000, 0],
  ['checking', 0, 20000],
])
txn('2026-04-15', 'Doctor', [
  ['medical', 7500, 0],
  ['hsa', 0, 7500],
])

// A balance check that agrees (checking on Feb 28:
// 1,000 + 2,800 − 100 − 500 + 2,800 − 1,800 − 120 + 2,800 = 6,880)
// and one that doesn't (Visa on Feb 28 is 45.00, not 50.00).
commands.push({
  entity: 'balanceAssertions',
  method: 'createBalanceAssertion',
  input: { id: rid('asrt', 'checking'), acctId: rid('acct', 'checking'), assertionDate: '2026-02-28', balance: 688000 },
})
commands.push({
  entity: 'balanceAssertions',
  method: 'createBalanceAssertion',
  input: { id: rid('asrt', 'visa'), acctId: rid('acct', 'visa'), assertionDate: '2026-02-28', balance: 5000 },
})

export const reportLedgerCommands: readonly Command[] = commands
