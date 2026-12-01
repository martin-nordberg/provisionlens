import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import type { Occurrence } from './expand.ts'

// Cash flow [FR-BUD-19, RPT-BUD-3]: the projected month-end balance of chosen cash accounts. It starts from today's
// ledger balances and adds the budgeted occurrences still to come: income in, spending and principal out, and money
// saved into an account outside the chosen ones out (saving into a chosen account only moves money among them). A
// month that ends below the floor is flagged. Integer cents.

/** How an occurrence moves the chosen cash: + in, − out, 0 when it stays among the chosen accounts. */
export function cashEffect(
  o: Occurrence,
  typeOf: (target: string) => AcctTypeStr | undefined,
  cash: ReadonlySet<string>,
): number {
  const target = (o.acctId ?? o.acctCtgId) as string
  const type = typeOf(target)
  if (type === 'INCOME') return o.amount
  if (type === 'ASSET' && cash.has(target)) return 0
  if (type === 'EXPENSE' || type === 'ASSET' || type === 'LIABILITY') return -o.amount
  return 0
}

export interface CashMonth {
  /** 1–12. */
  month: number
  /** Projected balance at the month's end. */
  balance: number
  /** Below the floor. */
  low: boolean
}

/** Month-end balances from the current month through December. */
export function projectCash(
  start: number,
  occurrences: readonly Occurrence[],
  typeOf: (target: string) => AcctTypeStr | undefined,
  cash: ReadonlySet<string>,
  today: string,
  floor: number,
): CashMonth[] {
  const byMonth = Array.from({ length: 13 }, () => 0)
  for (const o of occurrences) if (o.date > today) byMonth[o.month]! += cashEffect(o, typeOf, cash)
  const out: CashMonth[] = []
  let balance = start
  for (let m = Number(today.slice(5, 7)); m <= 12; m++) {
    balance += byMonth[m]!
    out.push({ month: m, balance, low: balance < floor })
  }
  return out
}
