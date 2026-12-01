import type { AccountCategory } from '../../ledger/accountCategories/AccountCategory.ts'
import type { Account } from '../../ledger/accounts/Account.ts'
import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import { flattenRows, type Months, rollup, zeroMonths } from '../../ledger/budget/rollup.ts'
import type { ExpandLine, Occurrence } from './expand.ts'
import { incomeBase, percentageTarget } from './percentage.ts'

// Tracking this year [FR-BUD-17, FR-BUD-18, D: OQ-BUD-16]: budget against actual for a period, at any level of the
// category tree, with the variance in cents and percent, and the year-end forecast — actuals to date plus the
// budgeted occurrences still to come. Integer cents throughout.

/** A period of the budget year: one month (0–11), a quarter (0–3), the year to date, or the full year. */
export type TrackPeriod =
  | { kind: 'month'; month: number }
  | { kind: 'quarter'; quarter: number }
  | { kind: 'ytd' }
  | { kind: 'year' }

/** The months a period covers, and for the year to date the last day counted. */
export function periodMonths(p: TrackPeriod, today: string): { months: Set<number>; through?: string } {
  const all = (from: number, to: number) => new Set(Array.from({ length: to - from + 1 }, (_, i) => from + i))
  switch (p.kind) {
    case 'month':
      return { months: new Set([p.month]) }
    case 'quarter':
      return { months: all(3 * p.quarter, 3 * p.quarter + 2) }
    case 'ytd':
      return { months: all(0, Number(today.slice(5, 7)) - 1), through: today }
    case 'year':
      return { months: all(0, 11) }
  }
}

/** Occurrences summed by a key, over a period's months and up to its last day. */
export function sumOccurrences(
  occurrences: readonly Occurrence[],
  key: (o: Occurrence) => string | undefined,
  period: { months: Set<number>; through?: string },
): Map<string, number> {
  const out = new Map<string, number>()
  for (const o of occurrences) {
    if (!period.months.has(o.month - 1) || (period.through !== undefined && o.date > period.through)) continue
    const k = key(o)
    if (k !== undefined) out.set(k, (out.get(k) ?? 0) + o.amount)
  }
  return out
}

/** Months summed over a period's months. */
export function sumPeriod(months: Months | undefined, period: { months: Set<number> }): number {
  return (months ?? []).reduce((s, v, i) => (period.months.has(i) ? s + v : s), 0)
}

/**
 * The budget as tracked [D: OQ-BUD-16]: percentage lines follow actual income in the months that have begun (through
 * the current month) and budgeted income after. Other occurrences are unchanged.
 */
export function trackedOccurrences(
  occurrences: readonly Occurrence[],
  lines: readonly ExpandLine[],
  actualByAccount: ReadonlyMap<string, Months>,
  roleOf: ReadonlyMap<string, string>,
  today: string,
): Occurrence[] {
  const percentages = lines.filter((l) => l.pattern.kind === 'percentage')
  if (percentages.length === 0) return [...occurrences]
  const current = Number(today.slice(5, 7))
  const amounts = [...actualByAccount].flatMap(([acctId, months]) =>
    months.map((amount, i) => ({ acctId, month: i + 1, amount })),
  )
  const actual = incomeBase(amounts, roleOf)
  const ids = new Set(percentages.map((l) => l.id))
  const kept = occurrences.filter((o) => !(ids.has(o.lineId) && o.month <= current))
  const year = occurrences[0]?.date.slice(0, 4) ?? today.slice(0, 4)
  for (const l of percentages) {
    const p = l.pattern as Extract<ExpandLine['pattern'], { kind: 'percentage' }>
    const target = percentageTarget(p.rate, p.base === 'gross-income' ? actual.gross : actual.net)
    for (let m = 1; m <= current; m++) {
      if (target[m - 1] === 0) continue
      kept.push({
        lineId: l.id,
        date: `${year}-${String(m).padStart(2, '0')}-01`,
        month: m,
        amount: target[m - 1]!,
        ...(l.acctId ? { acctId: l.acctId as string } : { acctCtgId: l.acctCtgId as string }),
      })
    }
  }
  return kept
}

/** Spending under budget is favorable; for income, saving and principal, more than budgeted is [FR-BUD-17]. */
export function favorable(acctType: AcctTypeStr, budget: number, actual: number): boolean {
  return acctType === 'EXPENSE' ? actual <= budget : actual >= budget
}

export interface ComparedRow {
  id: string
  name: string
  kind: 'category' | 'account'
  acctType: AcctTypeStr
  depth: number
  budget: number
  actual: number
  variance: number
  /** Variance as a fraction of the budget; undefined when nothing was budgeted. */
  pct: number | undefined
  favorable: boolean
}

/**
 * Budget against actual by the category tree for one period [FR-BUD-17]: both are rolled up over the same accounts
 * and categories, so every level (account, category, type) has its budget, actual and variance.
 */
export function compareByTree(
  budget: ReadonlyMap<string, number>,
  actual: ReadonlyMap<string, number>,
  accounts: readonly Account[],
  categories: readonly AccountCategory[],
): { rows: ComparedRow[]; totals: Record<AcctTypeStr, { budget: number; actual: number }> } {
  const keys = new Set([...budget.keys(), ...actual.keys()])
  // One "month" holds the period's total, so the rollup's tree and sums serve as-is.
  const as = (m: ReadonlyMap<string, number>) =>
    new Map([...keys].map((k) => [k, [m.get(k) ?? 0, ...zeroMonths().slice(1)]]))
  const b = rollup(as(budget), accounts, categories)
  const a = rollup(as(actual), accounts, categories)
  const rows: ComparedRow[] = []
  const totals = {} as Record<AcctTypeStr, { budget: number; actual: number }>
  for (const type of ['INCOME', 'EXPENSE', 'ASSET', 'LIABILITY', 'EQUITY'] as const) {
    const bRows = flattenRows(b.types[type].rows)
    const aRows = flattenRows(a.types[type].rows)
    bRows.forEach((r, i) => {
      const bv = r.total
      const av = aRows[i]!.total
      rows.push({
        id: r.id,
        name: r.name,
        kind: r.kind,
        acctType: type,
        depth: r.depth,
        budget: bv,
        actual: av,
        variance: av - bv,
        pct: bv !== 0 ? (av - bv) / Math.abs(bv) : undefined,
        favorable: favorable(type, bv, av),
      })
    })
    totals[type] = { budget: b.types[type].total, actual: a.types[type].total }
  }
  return { rows, totals }
}

export interface ForecastRow {
  budget: number
  actualToDate: number
  remaining: number
  forecast: number
}

/**
 * The year-end forecast [FR-BUD-18]: for each key, actuals to date plus the budgeted occurrences dated after today.
 * Keys are line ids or targets, as the caller groups them.
 */
export function yearEndForecast(
  occurrences: readonly Occurrence[],
  key: (o: Occurrence) => string | undefined,
  actualToDate: ReadonlyMap<string, Months>,
  today: string,
): Map<string, ForecastRow> {
  const out = new Map<string, ForecastRow>()
  const row = (k: string) => {
    let r = out.get(k)
    if (!r) {
      r = { budget: 0, actualToDate: 0, remaining: 0, forecast: 0 }
      out.set(k, r)
    }
    return r
  }
  for (const o of occurrences) {
    const k = key(o)
    if (k === undefined) continue
    const r = row(k)
    r.budget += o.amount
    if (o.date > today) r.remaining += o.amount
  }
  for (const [k, months] of actualToDate) row(k).actualToDate += months.reduce((s, v) => s + v, 0)
  for (const r of out.values()) r.forecast = r.actualToDate + r.remaining
  return out
}
