import { describe, expect, test } from 'bun:test'
import fc from 'fast-check'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { BalanceAssertion } from '@/ledger/balanceAssertions/BalanceAssertion.ts'
import { buildRegisterLines, buildRegisterRows, splitLabel } from '@/ledger/transactions/register.ts'
import {
  entriesFor,
  lineAmountPlaceholders,
  linesOf,
  linesProblem,
  ownLine,
} from '@/ledger/transactions/registerDraft.ts'
import type { Transaction } from '@/ledger/transactions/Transaction.ts'

// FR-LED-3: the register (from Checquery's buildRegisterLineItems/buildRegisterRows tests) and the register's
// transaction draft (Checquery's useTransactionRowForm).

const acct = (id: string, name: string, acctType: AcctTypeStr) => ({ id, name, acctType }) as unknown as Account
const accounts = [
  acct('checking', 'Checking', 'ASSET'),
  acct('groceries', 'Groceries', 'EXPENSE'),
  acct('salary', 'Salary', 'INCOME'),
  acct('taxes', 'Taxes', 'EXPENSE'),
  acct('visa', 'Visa', 'LIABILITY'),
]

let n = 0
function txn(postDate: string, entries: [string, number, number][], clearedDate?: string): Transaction {
  return {
    id: `txn${n++}`,
    postDate,
    clearedDate,
    description: 'x',
    code: '',
    needsReview: false,
    entries: entries.map(([acctId, debit, credit]) => ({ acctId, debit, credit })),
  } as unknown as Transaction
}

describe('buildRegisterLines', () => {
  const txns = [
    txn('2026-01-05', [
      ['groceries', 5000, 0],
      ['checking', 0, 5000],
    ]),
    txn('2026-01-01', [
      ['checking', 300000, 0],
      ['salary', 0, 400000],
      ['taxes', 100000, 0],
    ]),
    txn(
      '2026-01-02',
      [
        ['visa', 20000, 0],
        ['checking', 0, 20000],
      ],
      '2026-01-10',
    ),
  ]

  test('newest first by transaction date, with a running balance and offset labels', () => {
    const lines = buildRegisterLines(txns, accounts, [], 'checking', 'ASSET')
    expect(lines.map((l) => [l.date, l.amount, l.balance, l.offsetLabel])).toEqual([
      ['2026-01-10', -20000, 275000, 'Visa'],
      ['2026-01-05', -5000, 295000, 'Groceries'],
      ['2026-01-01', 300000, 300000, splitLabel],
    ])
  })

  test('liability and income registers count in their own normal direction', () => {
    expect(buildRegisterLines(txns, accounts, [], 'visa', 'LIABILITY').map((l) => [l.amount, l.balance])).toEqual([
      [-20000, -20000],
    ])
    expect(buildRegisterLines(txns, accounts, [], 'salary', 'INCOME').map((l) => l.amount)).toEqual([400000])
  })

  test('balance assertions sit above their date’s transactions, with the difference', () => {
    const lines = buildRegisterLines(txns, accounts, [], 'checking', 'ASSET')
    const assertion = (assertionDate: string, balance: number) =>
      ({ id: assertionDate, assertionDate, balance, acctId: 'checking' }) as unknown as BalanceAssertion
    const rows = buildRegisterRows(lines, [assertion('2026-01-05', 295000), assertion('2026-01-03', 250000)])
    expect(rows.map((r) => (r.kind === 'assertion' ? `A ${r.matches} ${r.difference}` : r.line.date))).toEqual([
      '2026-01-10',
      'A true 0',
      '2026-01-05',
      'A false -50000',
      '2026-01-01',
    ])
  })
})

describe('register drafts (Checquery: the register account balances the other lines)', () => {
  test("the register account's line balances the others", () => {
    // A paycheck deposited to checking: $4,000 salary (credit) less $1,000 federal tax (debit) is a $3,000 debit.
    expect(
      ownLine([
        { debit: 0, credit: 400000 },
        { debit: 100000, credit: 0 },
      ]),
    ).toEqual({ debit: 300000, credit: 0 })
    // A $50 grocery purchase from checking: the groceries debit makes a $50 credit to checking.
    expect(ownLine([{ debit: 5000, credit: 0 }])).toEqual({ debit: 0, credit: 5000 })
    expect(ownLine([])).toEqual({ debit: 0, credit: 0 })
  })

  test('lines from a transaction and back to entries', () => {
    const txn = {
      entries: [
        { acctId: 'checking', debit: 300000, credit: 0 },
        { acctId: 'salary', debit: 0, credit: 400000 },
        { acctId: 'federal', debit: 100000, credit: 0 },
      ],
    } as unknown as Transaction
    const lines = linesOf(txn, 'checking')
    expect(lines).toEqual([
      { acctId: 'salary', debit: 0, credit: 400000 },
      { acctId: 'federal', debit: 100000, credit: 0 },
    ])
    expect(entriesFor('checking', lines)).toEqual(txn.entries as never)
  })

  test("why lines can't be saved", () => {
    const line = (acctId: string, debit: number, credit: number) => ({ acctId, debit, credit })
    expect(linesProblem([], 'me')).toBe('Choose an account and enter an amount.')
    expect(linesProblem([line('', 0, 0)], 'me')).toBe('Choose an account and enter an amount.')
    expect(linesProblem([line('', 100, 0)], 'me')).toBe('Choose an account for every line.')
    expect(linesProblem([line('a', 0, 0)], 'me')).toBe('Enter an amount on every line.')
    expect(linesProblem([line('a', -100, 0)], 'me')).toContain('negative')
    expect(linesProblem([line('a', 100, 100)], 'me')).toBe('A line has a debit or a credit, not both.')
    expect(linesProblem([line('a', 100, 0), line('a', 0, 50)], 'me')).toBe('An account is on more than one line.')
    expect(linesProblem([line('me', 100, 0)], 'me')).toBe('A line can’t be this register’s own account.')
    expect(linesProblem([line('a', 100, 0), line('b', 0, 100)], 'me')).toBe('The lines add up to zero.')
    expect(linesProblem([line('a', 100, 0), line('', 0, 0)], 'me')).toBeNull()
  })

  test('entries are always in balance, and lines → entries → lines is the identity', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.boolean(), fc.integer({ min: 1, max: 1_000_000 })).map(([debit, cents]) => ({
            debit: debit ? cents : 0,
            credit: debit ? 0 : cents,
          })),
          { minLength: 1, maxLength: 5 },
        ),
        (sides) => {
          const lines = sides.map((x, i) => ({ acctId: `a${i}`, ...x }))
          const entries = entriesFor('me', lines)
          const debits = entries.reduce((s, e) => s + e.debit, 0)
          const credits = entries.reduce((s, e) => s + e.credit, 0)
          const back = linesOf({ entries } as unknown as Transaction, 'me')
          return debits === credits && JSON.stringify(back) === JSON.stringify(lines)
        },
      ),
    )
  })

  test("a line's placeholders follow the register's account type (Checquery's entryAmountPlaceholders)", () => {
    expect(lineAmountPlaceholders('ASSET')).toEqual({ debit: 'Expense', credit: 'Income' })
    expect(lineAmountPlaceholders('LIABILITY')).toEqual({ debit: 'Purchase', credit: 'Payment' })
    expect(lineAmountPlaceholders('INCOME')).toEqual({ debit: 'Income', credit: 'Refund' })
    expect(lineAmountPlaceholders('EXPENSE')).toEqual({ debit: 'Refund', credit: 'Expense' })
  })
})
