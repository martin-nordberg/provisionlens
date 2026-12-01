import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import { type Months, zeroMonths } from '../../ledger/budget/rollup.ts'
import { daysInMonth } from './calendar.ts'
import { splitCents } from './profiles.ts'

// Actuals for the budget [FR-BUD-16, D: OQ-LED-7]: entries posted to accounts, by posted date, month by month, in each
// account's normal direction (income and liabilities on the credit side, expenses and assets on the debit side), in
// integer cents. The store answers with totals per account per range (the reports service's rangeTotals).

/** The twelve months of a year as inclusive posted-date ranges. */
export function monthRanges(year: number): { start: string; end: string }[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m = String(i + 1).padStart(2, '0')
    return { start: `${year}-${m}-01`, end: `${year}-${m}-${daysInMonth(year, i + 1)}` }
  })
}

export const creditNormal = (t: AcctTypeStr) => t === 'INCOME' || t === 'LIABILITY' || t === 'EQUITY'

/** Monthly amounts per account from range totals over monthRanges (col = month index). */
export function monthlyByAccount(
  totals: readonly { col: number; acctId: string; debit: number; credit: number }[],
  typeOf: ReadonlyMap<string, AcctTypeStr>,
): Map<string, Months> {
  const out = new Map<string, Months>()
  for (const t of totals) {
    const type = typeOf.get(t.acctId)
    if (!type) continue
    let m = out.get(t.acctId)
    if (!m) {
      m = zeroMonths()
      out.set(t.acctId, m)
    }
    m[t.col]! += creditNormal(type) ? t.credit - t.debit : t.debit - t.credit
  }
  return out
}

/**
 * An amount in the budget's direction for its account type: income received (credits), and money going out for the
 * rest — an expense paid, money saved into an asset, a loan's principal paid down (debits).
 */
export const budgetAmount = (t: AcctTypeStr, debit: number, credit: number) =>
  t === 'INCOME' ? credit - debit : debit - credit

/** Actuals in the budget's direction per account and vendor (null: no vendor), month by month. */
export interface AccountVendorMonths {
  acctId: string
  vndrId: string | null
  months: Months
}

/** Range totals over monthRanges, grouped by vendor, as budget-direction months per account and vendor. */
export function actualsByAccountVendor(
  totals: readonly { col: number; acctId: string; vndrId: string | null; debit: number; credit: number }[],
  typeOf: ReadonlyMap<string, AcctTypeStr>,
): AccountVendorMonths[] {
  const byKey = new Map<string, AccountVendorMonths>()
  for (const t of totals) {
    const type = typeOf.get(t.acctId)
    if (!type) continue
    const key = `${t.acctId}|${t.vndrId ?? ''}`
    let row = byKey.get(key)
    if (!row) {
      row = { acctId: t.acctId, vndrId: t.vndrId, months: zeroMonths() }
      byKey.set(key, row)
    }
    row.months[t.col]! += budgetAmount(type, t.debit, t.credit)
  }
  return [...byKey.values()]
}

export interface MatchLine {
  id: string
  acctId?: string
  acctCtgId?: string
  vndrId?: string
  /** The line's budget for the year, to share actuals among plain lines on the same target. */
  annual: number
}

export interface BudgetActuals {
  /** Per line: its vendor's entries for a vendor line; its share of the rest for a plain line. */
  byLine: Map<string, Months>
  /** Per target with only vendor lines: the entries no line claims, shown as “other” [D: OQ-BUD-3]. */
  other: Map<string, Months>
  /**
   * Per account or category, for rollups: actuals land on the line target that covers their account (the account, or
   * the nearest category above it with a line), else on the account itself.
   */
  byTarget: Map<string, Months>
  /** Income and expense accounts with actuals that no line covers [FR-BUD-16, RPT-BUD-5]. */
  unbudgeted: Map<string, Months>
}

const add = (map: Map<string, Months>, key: string, months: readonly number[]) => {
  const m = map.get(key) ?? zeroMonths()
  months.forEach((v, i) => {
    m[i]! += v
  })
  map.set(key, m)
}

/**
 * Matches actuals to lines [FR-BUD-16, D: OQ-BUD-2, D: OQ-BUD-3]: an account's entries go to the lines covering it.
 * Among those, a vendor line takes its vendor's entries; the rest go to the plain lines, shared by their budgets, or
 * to “other” when there are none. Accounts with budget amounts but no line of their own (a loan's interest account)
 * count as budgeted.
 */
export function matchActuals(
  lines: readonly MatchLine[],
  actuals: readonly AccountVendorMonths[],
  coverOf: (acctId: string) => string | null,
  budgeted: ReadonlySet<string>,
  typeOf: ReadonlyMap<string, AcctTypeStr>,
): BudgetActuals {
  const out: BudgetActuals = { byLine: new Map(), other: new Map(), byTarget: new Map(), unbudgeted: new Map() }
  for (const l of lines) out.byLine.set(l.id, zeroMonths())
  const linesAt = new Map<string, MatchLine[]>()
  for (const l of lines) {
    const t = (l.acctId ?? l.acctCtgId) as string
    linesAt.set(t, [...(linesAt.get(t) ?? []), l])
  }
  for (const a of actuals) {
    const target = coverOf(a.acctId)
    if (target === null) {
      add(out.byTarget, a.acctId, a.months)
      const type = typeOf.get(a.acctId)
      if (!budgeted.has(a.acctId) && (type === 'INCOME' || type === 'EXPENSE')) add(out.unbudgeted, a.acctId, a.months)
      continue
    }
    add(out.byTarget, target, a.months)
    const here = linesAt.get(target) ?? []
    const vendorLine = a.vndrId !== null ? here.find((l) => l.vndrId === a.vndrId) : undefined
    if (vendorLine) {
      add(out.byLine, vendorLine.id, a.months)
      continue
    }
    const plain = here.filter((l) => l.vndrId === undefined)
    if (plain.length === 0) {
      add(out.other, target, a.months)
      continue
    }
    const weights = plain.map((l) => Math.max(0, l.annual))
    a.months.forEach((v, i) => {
      splitCents(v, weights).forEach((share, k) => {
        out.byLine.get(plain[k]!.id)![i]! += share
      })
    })
  }
  return out
}
