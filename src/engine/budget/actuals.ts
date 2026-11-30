import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import { type Months, zeroMonths } from '../../ledger/budget/rollup.ts'
import { daysInMonth } from './calendar.ts'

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
