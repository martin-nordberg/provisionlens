import type { Account } from '@/ledger/accounts/Account.ts'
import type { BalanceAssertion } from '@/ledger/balanceAssertions/BalanceAssertion.ts'
import type { LabeledRange } from '@/ledger/reports/columns.ts'
import { columnAmounts, type ReportRow, type ReportSection } from '@/ledger/reports/grouping.ts'
import { addDays } from '@/ledger/reports/periods.ts'
import type { DateRange, RangeTotal } from '@/ledger/services/reports/IReportQrySvc.ts'
import type { RegisterLine } from '@/ledger/transactions/register.ts'

// The ledger's charts [RPT-LED-3 to RPT-LED-7]: series built from the same totals as the tables beneath them, so
// chart and table always agree [FR-RPT-1, FR-RPT-6]. Amounts are cents.

// ---- Net worth over time [RPT-LED-3] ----

/** The ranges for month-end balances: everything before the first month, then each month's changes. */
export function netWorthRanges(months: readonly LabeledRange[]): DateRange[] {
  return [{ start: '', end: addDays(months[0]!.start, -1) }, ...months.map(({ start, end }) => ({ start, end }))]
}

export interface NetWorthPoint {
  label: string
  /** The month's last day (or today). */
  end: string
  assets: number
  liabilities: number
  netWorth: number
}

/** Month-end assets, liabilities and net worth, from the totals of netWorthRanges (col 0 is the opening). */
export function netWorthSeries(
  totals: readonly RangeTotal[],
  accounts: readonly Account[],
  months: readonly LabeledRange[],
): NetWorthPoint[] {
  const amounts = columnAmounts(totals, accounts, months.length + 1)
  const type = new Map(accounts.map((a) => [a.id as string, a.acctType]))
  const changes = Array.from({ length: months.length + 1 }, () => ({ assets: 0, liabilities: 0 }))
  for (const [acctId, values] of amounts) {
    const t = type.get(acctId)
    if (t !== 'ASSET' && t !== 'LIABILITY') continue
    values.forEach((v, i) => {
      if (t === 'ASSET') changes[i]!.assets += v
      else changes[i]!.liabilities += v
    })
  }
  let assets = changes[0]!.assets
  let liabilities = changes[0]!.liabilities
  return months.map((m, i) => {
    assets += changes[i + 1]!.assets
    liabilities += changes[i + 1]!.liabilities
    return { label: m.label, end: m.end, assets, liabilities, netWorth: assets - liabilities }
  })
}

// ---- Account balance history [RPT-LED-4] ----

export interface BalancePoint {
  label: string
  end: string
  balance: number
}

/**
 * One account's month-end balances by posted date (as the balance sheet has them), from the totals of
 * netWorthRanges.
 */
export function accountBalanceSeries(
  totals: readonly RangeTotal[],
  account: Account,
  months: readonly LabeledRange[],
): BalancePoint[] {
  const values = columnAmounts(totals, [account], months.length + 1).get(account.id) ?? []
  let balance = values[0] ?? 0
  return months.map((m, i) => {
    balance += values[i + 1] ?? 0
    return { label: m.label, end: m.end, balance }
  })
}

export interface AssertionMark {
  date: string
  /** The statement's balance. */
  stated: number
  /** The register's balance at the end of that date. */
  balance: number
  matches: boolean
}

/**
 * The account's balance checks between two dates, each compared with the register's balance at the end of its date
 * (by transaction date, as the register and the Balance checks page compare them).
 */
export function assertionMarks(
  lines: readonly RegisterLine[],
  assertions: readonly BalanceAssertion[],
  first: string,
  last: string,
): AssertionMark[] {
  const ascending = [...lines].reverse() // lines are newest first
  const at = (date: string) => {
    let balance = 0
    for (const l of ascending) {
      if (l.date > date) break
      balance = l.balance
    }
    return balance
  }
  return assertions
    .filter((a) => a.assertionDate >= first && a.assertionDate <= last)
    .map((a) => {
      const balance = at(a.assertionDate)
      return { date: a.assertionDate, stated: a.balance, balance, matches: a.balance === balance }
    })
}

// ---- Spending by category [RPT-LED-5] ----

/** The rows directly under a group (or the section's top level), largest first, without zero rows. */
export function childRows(section: ReportSection, parentId?: string): ReportRow[] {
  const rows = section.rows
  let from = 0
  let depth = 0
  if (parentId !== undefined) {
    const i = rows.findIndex((r) => r.id === parentId)
    if (i < 0) return []
    from = i + 1
    depth = rows[i]!.depth + 1
  }
  const out: ReportRow[] = []
  for (let i = from; i < rows.length; i++) {
    const r = rows[i]!
    if (r.depth < depth) break
    if (r.depth === depth && r.values[0] !== 0) out.push(r)
  }
  return out.sort((a, b) => b.values[0]! - a.values[0]! || a.label.localeCompare(b.label))
}

/** The groups from the top of the tree down to a row, for the drill-down trail. */
export function rowPath(section: ReportSection, id: string): ReportRow[] {
  const i = section.rows.findIndex((r) => r.id === id)
  if (i < 0) return []
  const path = [section.rows[i]!]
  for (let j = i - 1, depth = section.rows[i]!.depth; j >= 0 && depth > 0; j--) {
    if (section.rows[j]!.depth < depth) {
      path.unshift(section.rows[j]!)
      depth = section.rows[j]!.depth
    }
  }
  return path
}

// ---- Category trend [RPT-LED-6] ----

/** The rows to chart: the chosen ones, or else the three biggest top-level spending categories. */
export function trendRows(sections: ReportSection[], ids: string[] | undefined): ReportRow[] {
  const all = sections.flatMap((s) => s.rows)
  if (ids && ids.length > 0) return ids.map((id) => all.find((r) => r.id === id)).filter((r): r is ReportRow => !!r)
  const sum = (r: ReportRow) => r.values.reduce((s, v) => s + v, 0)
  const expenses = sections.find((s) => s.id === 'expenses')
  return (expenses?.rows ?? [])
    .filter((r) => r.depth === 0)
    .sort((a, b) => sum(b) - sum(a))
    .slice(0, 3)
}

// ---- Income vs. spending by month [RPT-LED-7] ----

export interface IncomeSpendingPoint {
  label: string
  income: number
  spending: number
  net: number
}

export function incomeVsSpending(
  income: ReportSection,
  expenses: ReportSection,
  months: readonly LabeledRange[],
): IncomeSpendingPoint[] {
  return months.map((m, i) => ({
    label: m.label,
    income: income.totals[i] ?? 0,
    spending: expenses.totals[i] ?? 0,
    net: (income.totals[i] ?? 0) - (expenses.totals[i] ?? 0),
  }))
}
