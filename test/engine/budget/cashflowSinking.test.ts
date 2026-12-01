import { describe, expect, test } from 'bun:test'
import { projectCash } from '@/engine/budget/cashflow.ts'
import type { Occurrence } from '@/engine/budget/expand.ts'
import { earmarkBalances, rolloverMonths, rollsOver } from '@/engine/budget/sinking.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'

// FR-BUD-19, FR-BUD-20, D: OQ-BUD-9, D: OQ-BUD-10: earmark balances, rollover, and a cash-flow month below the floor.

const m = (...v: number[]) => [...v, ...Array(12 - v.length).fill(0)]

describe('sinking funds and rollover', () => {
  test('an earmark grows by its monthly share and is spent down by actuals', () => {
    // Car repairs: $1,200 a year, $100 a month; a $450 repair in March, $50 in April.
    const share = m(10_000, 10_000, 10_000, 10_000, 10_000, 10_000)
    const actual = m(0, 0, 45_000, 5_000)
    const e = earmarkBalances(share, actual, 4)
    expect(e.map((x) => x.balance)).toEqual([10_000, 20_000, -15_000, -10_000])
    expect(e.reduce((s, x) => s + x.setAside, 0)).toBe(40_000)
    expect(e.reduce((s, x) => s + x.spent, 0)).toBe(50_000)
    expect(earmarkBalances(share, actual, 2, 30_000).at(-1)!.balance).toBe(50_000)
  })

  test('rollover carries unspent amounts forward, not overspending', () => {
    const r = rolloverMonths(m(10_000, 10_000, 10_000, 10_000), m(6_000, 18_000, 4_000, 10_000), 4)
    expect(r.map((x) => [x.carried, x.available])).toEqual([
      [0, 10_000],
      [4_000, 14_000],
      [0, 10_000],
      [6_000, 16_000],
    ])
  })

  test('rollover is off by default and on for earmarked irregular lines', () => {
    expect(rollsOver({ pattern: { kind: 'irregular' } })).toBe(false)
    expect(rollsOver({ earmark: true, pattern: { kind: 'irregular' } })).toBe(true)
    expect(rollsOver({ earmark: true, rollover: false, pattern: { kind: 'irregular' } })).toBe(false)
    expect(rollsOver({ rollover: true, pattern: { kind: 'recurring' } })).toBe(true)
  })
})

describe('cash flow', () => {
  const types: Record<string, AcctTypeStr> = {
    salary: 'INCOME',
    rent: 'EXPENSE',
    savings: 'ASSET',
    ira: 'ASSET',
    card: 'LIABILITY',
  }
  const occ = (acctId: string, date: string, amount: number): Occurrence => ({
    lineId: acctId,
    acctId,
    date,
    month: Number(date.slice(5, 7)),
    amount,
  })
  test('month-end balances from today, with a month below the floor flagged', () => {
    const occurrences = [
      occ('salary', '2027-10-01', 400_000), // before today: already in the balance
      occ('salary', '2027-11-01', 400_000),
      occ('salary', '2027-12-01', 400_000),
      occ('rent', '2027-10-20', 150_000),
      occ('rent', '2027-11-20', 150_000),
      occ('rent', '2027-12-20', 150_000),
      occ('card', '2027-11-25', 600_000), // paying down a card: out
      occ('savings', '2027-12-05', 50_000), // into a chosen cash account: no change
      occ('ira', '2027-12-06', 50_000), // into an IRA: out
    ]
    const months = projectCash(
      300_000,
      occurrences,
      (t) => types[t],
      new Set(['checking', 'savings']),
      '2027-10-15',
      100_000,
    )
    expect(months).toEqual([
      { month: 10, balance: 150_000, low: false },
      { month: 11, balance: -200_000, low: true },
      { month: 12, balance: 0, low: true },
    ])
  })
})
