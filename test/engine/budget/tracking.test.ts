import { describe, expect, test } from 'bun:test'
import { type AccountVendorMonths, actualsByAccountVendor, matchActuals } from '@/engine/budget/actuals.ts'
import { type ExpandLine, expandBudget } from '@/engine/budget/expand.ts'
import {
  compareByTree,
  periodMonths,
  sumOccurrences,
  sumPeriod,
  trackedOccurrences,
  yearEndForecast,
} from '@/engine/budget/forecast.ts'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { acctCtgIdExpenses, acctCtgIdIncome } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { lineTargetFor } from '@/ledger/budget/lines.ts'
import { type Pattern, patternSchema } from '@/ledger/budget/pattern.ts'
import type { Months } from '@/ledger/budget/rollup.ts'

// FR-BUD-15 to FR-BUD-18, D: OQ-BUD-3, D: OQ-BUD-16: actuals matched to lines, budget against actual, and the year-end
// forecast, checked against hand-computed values. Today is 2027-04-15.

const today = '2027-04-15'
const ctg = (id: string, parentCtgId: string, acctType = 'EXPENSE') =>
  ({ id, parentCtgId, acctType, name: id, description: '' }) as unknown as AccountCategory
const acct = (id: string, parentCtgId: string, acctType = 'EXPENSE', role = 'other-expense') =>
  ({ id, parentCtgId, acctType, name: id, role, roleAttrs: {} }) as unknown as Account
const categories = [ctg('home', acctCtgIdExpenses), ctg('utilities', 'home'), ctg('jobs', acctCtgIdIncome, 'INCOME')]
const accounts = [
  acct('electric', 'utilities'),
  acct('water', 'utilities'),
  acct('groceries', acctCtgIdExpenses),
  acct('subscriptions', acctCtgIdExpenses),
  acct('dining', acctCtgIdExpenses),
  acct('salary', 'jobs', 'INCOME', 'wages'),
  acct('church', acctCtgIdExpenses, 'EXPENSE', 'charitable-giving'),
]
const typeOf = new Map(accounts.map((a) => [a.id as string, a.acctType]))
const roleOf = new Map(accounts.map((a) => [a.id as string, a.role as string]))
const monthly = (amount: number, day: number) => ({
  kind: 'recurring',
  amount,
  frequency: { unit: 'month', every: 1 },
  anchor: `2027-01-${String(day).padStart(2, '0')}`,
})
const line = (id: string, target: object, pattern: object): ExpandLine & BudgetLine =>
  ({ id, bdgtId: 'b', description: '', ...target, pattern: patternSchema.parse(pattern) as Pattern }) as never
const lines = [
  line('L1', { acctId: 'salary' }, monthly(500_000, 1)),
  line('L2', { acctCtgId: 'utilities' }, monthly(20_000, 1)),
  line('L3', { acctId: 'groceries' }, monthly(60_000, 15)),
  line('L4', { acctId: 'subscriptions', vndrId: 'netflix' }, monthly(1_500, 20)),
]
const m = (...v: number[]): Months => [...v, ...Array(12 - v.length).fill(0)]
const actuals: AccountVendorMonths[] = [
  { acctId: 'salary', vndrId: null, months: m(500_000, 500_000, 500_000, 500_000) },
  { acctId: 'electric', vndrId: null, months: m(15_000, 16_000, 12_000) },
  { acctId: 'water', vndrId: null, months: m(5_000, 5_000, 5_000) },
  { acctId: 'groceries', vndrId: 'grocer', months: m(65_000, 58_000, 61_000, 30_000) },
  { acctId: 'subscriptions', vndrId: 'netflix', months: m(1_500, 1_500, 1_500) },
  { acctId: 'subscriptions', vndrId: 'spotify', months: m(1_000, 1_000, 1_000) },
  { acctId: 'dining', vndrId: null, months: m(0, 8_000) },
]

function track() {
  const expanded = expandBudget(lines, 2027, { roles: roleOf })
  const annual = (id: string) => (expanded.byLine.get(id) ?? []).reduce((s, v) => s + v, 0)
  const tree = { accounts, categories }
  const cover = (acctId: string) => {
    const t = lineTargetFor(acctId, lines, tree)
    return t ? ('acctId' in t ? t.acctId : t.acctCtgId) : null
  }
  const matched = matchActuals(
    lines.map((l) => ({ ...l, id: l.id as string, annual: annual(l.id as string) })) as never,
    actuals,
    cover,
    new Set(expanded.byTarget.keys()),
    typeOf,
  )
  return { expanded, matched }
}

describe('actuals matched to lines', () => {
  test('vendor lines take their vendor; the rest is “other”; category lines collect their accounts; unbudgeted appear', () => {
    const { matched } = track()
    expect(matched.byLine.get('L4')!.slice(0, 3)).toEqual([1_500, 1_500, 1_500])
    expect(matched.other.get('subscriptions')!.slice(0, 3)).toEqual([1_000, 1_000, 1_000])
    expect(matched.byLine.get('L2')!.slice(0, 3)).toEqual([20_000, 21_000, 17_000])
    expect(matched.byTarget.get('utilities')!.slice(0, 3)).toEqual([20_000, 21_000, 17_000])
    expect([...matched.unbudgeted.keys()]).toEqual(['dining'])
    expect(matched.byLine.get('L3')![3]).toBe(30_000) // a plain line takes every vendor's entries
  })

  test('range totals by vendor become budget-direction months: income on the credit side, the rest debits', () => {
    const rows = actualsByAccountVendor(
      [
        { col: 0, acctId: 'salary', vndrId: null, debit: 0, credit: 500_000 },
        { col: 0, acctId: 'groceries', vndrId: 'grocer', debit: 65_000, credit: 0 },
        { col: 0, acctId: 'groceries', vndrId: 'grocer', debit: 0, credit: 5_000 },
      ],
      typeOf,
    )
    expect(rows.map((r) => [r.acctId, r.months[0]])).toEqual([
      ['salary', 500_000],
      ['groceries', 60_000],
    ])
  })
})

describe('budget against actual, and the forecast', () => {
  test('year to date by the category tree, with variances in cents and percent', () => {
    const { expanded, matched } = track()
    const period = periodMonths({ kind: 'ytd' }, today)
    const budget = sumOccurrences(expanded.occurrences, (o) => o.acctId ?? o.acctCtgId, period)
    const actual = new Map([...matched.byTarget].map(([k, v]) => [k, sumPeriod(v, period)]))
    const { rows, totals } = compareByTree(budget, actual, accounts, categories)
    // Budget: utilities 4 × $200, groceries 4 × $600 (the 15th is today), Netflix 3 × $15 (the 20th is ahead).
    expect(totals.EXPENSE).toEqual({ budget: 324_500, actual: 287_500 })
    expect(totals.INCOME).toEqual({ budget: 2_000_000, actual: 2_000_000 })
    const home = rows.find((r) => r.id === 'home')!
    expect([home.budget, home.actual, home.variance, home.favorable]).toEqual([80_000, 58_000, -22_000, true])
    expect(home.pct).toBeCloseTo(-0.275)
    const dining = rows.find((r) => r.id === 'dining')!
    expect([dining.budget, dining.actual, dining.pct, dining.favorable]).toEqual([0, 8_000, undefined, false])
    // A quarter and a month.
    const q1 = periodMonths({ kind: 'quarter', quarter: 0 }, today)
    expect(sumPeriod(matched.byTarget.get('groceries'), q1)).toBe(184_000)
    expect(periodMonths({ kind: 'month', month: 11 }, today).months).toEqual(new Set([11]))
  })

  test('the year-end forecast: actuals to date plus the occurrences still to come', () => {
    const { expanded, matched } = track()
    const f = yearEndForecast(expanded.occurrences, (o) => o.lineId, matched.byLine, today)
    expect(f.get('L1')).toEqual({
      budget: 6_000_000,
      actualToDate: 2_000_000,
      remaining: 4_000_000,
      forecast: 6_000_000,
    })
    expect(f.get('L2')).toEqual({ budget: 240_000, actualToDate: 58_000, remaining: 160_000, forecast: 218_000 })
    expect(f.get('L3')).toEqual({ budget: 720_000, actualToDate: 214_000, remaining: 480_000, forecast: 694_000 })
    expect(f.get('L4')).toEqual({ budget: 18_000, actualToDate: 4_500, remaining: 13_500, forecast: 18_000 })
  })

  test('a percentage line is tracked against actual income, and budgeted from budgeted income after', () => {
    const giving = line('G', { acctId: 'church' }, { kind: 'percentage', rate: 0.1, base: 'gross-income' })
    const all = [...lines, giving]
    const expanded = expandBudget(all, 2027, { roles: roleOf })
    const actualByAccount = new Map([['salary', m(500_000, 500_000, 600_000, 500_000)]])
    const tracked = trackedOccurrences(expanded.occurrences, all, actualByAccount, roleOf, today)
    const g = tracked.filter((o) => o.lineId === 'G').sort((a, b) => a.month - b.month)
    expect(g.map((o) => o.amount)).toEqual([50_000, 50_000, 60_000, 50_000, ...Array(8).fill(50_000)])
  })
})
