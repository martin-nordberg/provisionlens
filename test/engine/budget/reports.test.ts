import { describe, expect, test } from 'bun:test'
import type { Occurrence } from '@/engine/budget/expand.ts'
import { columnsByTree, givingByMonth, spendingPace, upcoming } from '@/engine/budget/reports.ts'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { acctCtgIdExpenses } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { Account } from '@/ledger/accounts/Account.ts'

// RPT-BUD-6, RPT-BUD-7, RPT-BUD-9, RPT-BUD-10, FR-BUD-22: the budget reports' totals.

const m = (...v: number[]) => [...v, ...Array(12 - v.length).fill(0)]
const occ = (acctId: string, date: string, amount: number): Occurrence => ({
  lineId: acctId,
  acctId,
  date,
  month: Number(date.slice(5, 7)),
  amount,
})

describe('budget reports', () => {
  test('draft vs. last year: three columns rolled up side by side', () => {
    const categories = [
      { id: 'home', parentCtgId: acctCtgIdExpenses, acctType: 'EXPENSE', name: 'Home' },
    ] as AccountCategory[]
    const accounts = [
      { id: 'rent', parentCtgId: 'home', acctType: 'EXPENSE', name: 'Rent' },
      { id: 'power', parentCtgId: 'home', acctType: 'EXPENSE', name: 'Power' },
      { id: 'food', parentCtgId: acctCtgIdExpenses, acctType: 'EXPENSE', name: 'Food' },
    ] as unknown as Account[]
    const draft = new Map([
      ['rent', 1_900_000],
      ['power', 240_000],
      ['food', 800_000],
    ])
    const forecast = new Map([
      ['rent', 1_800_000],
      ['food', 760_000],
    ])
    const lastYear = new Map([['home', 1_950_000]]) // actuals that landed on a category line
    const { rows, totals } = columnsByTree([draft, forecast, lastYear], accounts, categories)
    expect(rows.find((r) => r.id === 'home')!.values).toEqual([2_140_000, 1_800_000, 1_950_000])
    expect(rows.find((r) => r.id === 'power')!.values).toEqual([240_000, 0, 0])
    expect(totals.EXPENSE).toEqual([2_940_000, 2_560_000, 1_950_000])
  })

  test('spending pace: cumulative budget for the year, actuals through the month counted', () => {
    const pace = spendingPace(m(100, 100, 100, 100), m(90, 150, 80, 999), 3)
    expect(pace.budget.slice(0, 4)).toEqual([100, 200, 300, 400])
    expect(pace.actual.slice(0, 4)).toEqual([90, 240, 320, null])
    expect(pace.budget[11]).toBe(400)
  })

  test('giving against its target', () => {
    const giving = new Set(['church', 'charity'])
    const g = givingByMonth(
      [occ('church', '2027-01-31', 50_000), occ('church', '2027-02-28', 50_000), occ('food', '2027-01-31', 99)],
      new Map([
        ['church', m(50_000, 40_000)],
        ['charity', m(0, 10_000, 5_000)],
        ['food', m(1)],
      ]),
      (t) => giving.has(t),
    )
    expect(g.target.slice(0, 3)).toEqual([50_000, 50_000, 0])
    expect(g.actual.slice(0, 3)).toEqual([50_000, 50_000, 5_000])
  })

  test('upcoming: the next days’ occurrences in date order, today excluded', () => {
    const all = [
      occ('rent', '2027-04-01', 1),
      occ('pay', '2027-03-20', 2),
      occ('pay', '2027-03-06', 3),
      occ('x', '2027-03-05', 4),
    ]
    expect(upcoming(all, '2027-03-05', 14).map((o) => o.date)).toEqual(['2027-03-06'])
    expect(upcoming(all, '2027-03-05', 28).map((o) => o.date)).toEqual(['2027-03-06', '2027-03-20', '2027-04-01'])
  })
})
