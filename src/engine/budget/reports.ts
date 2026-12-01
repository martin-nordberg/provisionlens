import type { AccountCategory } from '../../ledger/accountCategories/AccountCategory.ts'
import type { Account } from '../../ledger/accounts/Account.ts'
import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import { flattenRows, type Months, rollup, zeroMonths } from '../../ledger/budget/rollup.ts'
import type { Occurrence } from './expand.ts'

// The budget reports' numbers [RPT-BUD-4, RPT-BUD-6, RPT-BUD-7, RPT-BUD-9, RPT-BUD-10, FR-BUD-22]. Pure functions over
// occurrences and actuals, in integer cents, so every chart's table equivalent has the same totals.

export interface ColumnRow {
  id: string
  name: string
  kind: 'category' | 'account'
  acctType: AcctTypeStr
  depth: number
  values: number[]
}

/**
 * Several amounts per account or category, rolled up by the category tree side by side (a draft, a forecast and
 * actuals, say): every column is rolled up over the same accounts and categories, so the rows line up.
 */
export function columnsByTree(
  columns: readonly ReadonlyMap<string, number>[],
  accounts: readonly Account[],
  categories: readonly AccountCategory[],
): { rows: ColumnRow[]; totals: Record<AcctTypeStr, number[]> } {
  const keys = new Set(columns.flatMap((c) => [...c.keys()]))
  const rolled = columns.map((c) =>
    rollup(new Map([...keys].map((k) => [k, [c.get(k) ?? 0, ...zeroMonths().slice(1)]])), accounts, categories),
  )
  const rows: ColumnRow[] = []
  const totals = {} as Record<AcctTypeStr, number[]>
  for (const type of ['INCOME', 'EXPENSE', 'ASSET', 'LIABILITY', 'EQUITY'] as const) {
    const flat = rolled.map((r) => flattenRows(r.types[type].rows))
    flat[0]!.forEach((r, i) => {
      rows.push({
        id: r.id,
        name: r.name,
        kind: r.kind,
        acctType: type,
        depth: r.depth,
        values: flat.map((f) => f[i]!.total),
      })
    })
    totals[type] = rolled.map((r) => r.types[type].total)
  }
  return { rows, totals }
}

/** Cumulative budget and actual through each month [RPT-BUD-9]; actuals stop at the last month counted. */
export function spendingPace(
  budget: Months,
  actual: Months,
  through: number,
): { budget: number[]; actual: (number | null)[] } {
  let b = 0
  let a = 0
  return {
    budget: budget.map((v) => {
      b += v
      return b
    }),
    actual: actual.map((v, i) => {
      if (i >= through) return null
      a += v
      return a
    }),
  }
}

/**
 * Giving against its target, month by month [FR-BUD-22, RPT-BUD-6]: the target is what the budget gives (percentage
 * lines following actual income), the actual is what was given, on accounts in the giving planning group.
 */
export function givingByMonth(
  occurrences: readonly Occurrence[],
  actualByAccount: ReadonlyMap<string, Months>,
  isGiving: (target: string) => boolean,
): { target: Months; actual: Months } {
  const target = zeroMonths()
  for (const o of occurrences) if (isGiving((o.acctId ?? o.acctCtgId) as string)) target[o.month - 1]! += o.amount
  const actual = zeroMonths()
  for (const [id, m] of actualByAccount) {
    if (!isGiving(id)) continue
    m.forEach((v, i) => {
      actual[i]! += v
    })
  }
  return { target, actual }
}

/** Budgeted occurrences from the day after `today` through `days` days on [RPT-BUD-10], by date. */
export function upcoming(occurrences: readonly Occurrence[], today: string, days: number): Occurrence[] {
  const end = new Date(`${today}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + days)
  const last = end.toISOString().slice(0, 10)
  return occurrences.filter((o) => o.date > today && o.date <= last).sort((a, b) => a.date.localeCompare(b.date))
}
