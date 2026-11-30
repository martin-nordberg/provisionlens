import type { Account } from '../../ledger/accounts/Account.ts'
import type { Pattern } from '../../ledger/budget/pattern.ts'
import { type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import { amortize } from '../building/loans.ts'
import { clampedDay, dayToIso, isoToDay, monthOf, parseYmd, shiftWeekend, toDay } from './calendar.ts'
import type { ExpandLine, Occurrence } from './expand.ts'

// Loan-payment lines [FR-BUD-6, D: OQ-BUD-11]: each month's payment splits into principal, on the loan's liability
// account (the line), and interest, on the expense account linked to the loan (a mortgage-interest, student-loan
// interest or other-interest role). The split follows the loan's amortization from its ledger balance, so the year's
// interest matches the lender's table; payments between the balance's date and the budget year are applied first, so a
// draft for next year starts from the balance the loan will have then.

type LoanPattern = Extract<Pattern, { kind: 'loan-payment' }>

/** What the engine needs to know about one loan. Amounts in cents. */
export interface LoanState {
  /** The loan's balance at the end of `asOf` (positive: owed). */
  balance: number
  asOf: string
  annualRate: number
  /** The role's monthly payment (interest and principal). */
  payment: number
  /** The expense account linked to the loan, where interest goes; without one, interest isn't budgeted. */
  interestAcctId?: string
}

/** Each loan account's state from the ledger: its role's rate and payment, and its balance on `asOf`. */
export function loanStates(
  accounts: readonly Pick<Account, 'id' | 'role' | 'roleAttrs'>[],
  balances: ReadonlyMap<string, number>,
  asOf: string,
): Map<string, LoanState> {
  const out = new Map<string, LoanState>()
  for (const a of accounts) {
    if (!roleCatalog[a.role as RoleId]?.budget.loanPayment) continue
    const attrs = (a.roleAttrs ?? {}) as Record<string, unknown>
    const interest = accounts.find((x) => (x.roleAttrs as Record<string, unknown> | undefined)?.loan === a.id)
    out.set(a.id as string, {
      balance: balances.get(a.id as string) ?? 0,
      asOf,
      annualRate: typeof attrs.rate === 'number' ? attrs.rate : 0,
      payment: typeof attrs.payment === 'number' ? attrs.payment : 0,
      ...(interest ? { interestAcctId: interest.id as string } : {}),
    })
  }
  return out
}

/** A loan-payment line's principal and interest occurrences in a year. */
export function loanPaymentOccurrences(line: ExpandLine, year: number, loan: LoanState | undefined): Occurrence[] {
  const p = line.pattern as LoanPattern
  if (!loan || !line.acctId) return []
  const payment = p.amount ?? loan.payment
  // Payment months from the month after the balance's date through December of the budget year.
  const asOf = parseYmd(loan.asOf)
  const asOfDay = isoToDay(loan.asOf)
  const months: { y: number; m: number }[] = []
  for (let k = asOf.y * 12 + asOf.m - 1; k <= year * 12 + 11; k++) {
    const y = Math.floor(k / 12)
    const m = (k % 12) + 1
    if (clampedDay(y, m, p.day) > asOfDay) months.push({ y, m })
  }
  const rows = amortize(
    { balance: loan.balance, annualRate: loan.annualRate, payment, extra: p.extra, round: Math.round },
    months.length,
  )
  const out: Occurrence[] = []
  rows.forEach((row, k) => {
    const { y, m } = months[k]!
    if (y !== year) return
    const day = shiftWeekend(clampedDay(y, m, p.day), p.shift)
    const date = dayToIso(Math.min(Math.max(day, toDay(year, 1, 1)), toDay(year, 12, 31)))
    const base = { lineId: line.id, date, month: monthOf(isoToDay(date)) }
    out.push({ ...base, amount: row.principal, acctId: line.acctId as string, part: 'principal' })
    if (loan.interestAcctId && row.interest > 0) {
      out.push({ ...base, amount: row.interest, acctId: loan.interestAcctId, part: 'interest' })
    }
  })
  return out
}
