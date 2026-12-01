import type { YearRow } from '../sim/path.ts'

// Household outputs for the working years [FR-BLD-5]: the savings rate, the debt-free date and net worth, from a
// path's year rows. Net worth is liquid savings plus home equity, less debts other than the mortgage (the mortgage is
// already out of home equity). Dollars, nominal unless divided by the row's price.

export const netWorthOf = (r: YearRow): number =>
  r.liquid + (r.homeEquity ?? 0) + (r.childAccounts ?? 0) - (r.debtBalance ?? 0)

export interface HouseholdOutputs {
  /** The first year's savings rate: everything saved over wages and self-employment income. */
  savingsRate: number | null
  /** The average savings rate over the working years (saved / earned, summed). */
  averageSavingsRate: number | null
  /** The first year with no debt left, mortgage included; null if never within the path. */
  debtFreeYear: number | null
  /** Whether there was debt to pay off at all. */
  hadDebt: boolean
  /** The last year with wages (the hand-off to retirement), and real net worth at its end. */
  lastWorkingYear: number | null
  netWorthAtRetirement: number | null
  /** Years in which savings were drawn to cover a shortfall while working. */
  shortfallYears: number[]
}

export function householdOutputs(rows: readonly YearRow[]): HouseholdOutputs {
  const working = rows.filter((r) => r.saved !== undefined)
  const first = working[0]
  const earned = working.reduce((s, r) => s + r.earnings, 0)
  const saved = working.reduce((s, r) => s + (r.saved ?? 0), 0)
  const owes = (r: YearRow) => (r.debtBalance ?? 0) + (r.mortgageBalance ?? 0) > 0.5
  // Debt owed when the plan starts counts even if the first year pays it off.
  const paying = (r: YearRow) =>
    owes(r) || (r.debtPayments ?? 0) > 0.5 || ((r.housing ?? 0) > 0.5 && (r.mortgageBalance ?? 0) > 0)
  const hadDebt = rows.some(paying)
  const debtFree = hadDebt
    ? rows.find((r, i) => !owes(r) && (i === 0 ? paying(r) : owes(rows[i - 1]!) || paying(rows[i - 1]!)))
    : undefined
  const last = working.at(-1)
  return {
    savingsRate: first && first.earnings > 0 ? (first.saved ?? 0) / first.earnings : null,
    averageSavingsRate: earned > 0 ? saved / earned : null,
    debtFreeYear: debtFree && rows.slice(rows.indexOf(debtFree)).every((r) => !owes(r)) ? debtFree.year : null,
    hadDebt,
    lastWorkingYear: last?.year ?? null,
    netWorthAtRetirement: last ? netWorthOf(last) / last.price : null,
    shortfallYears: working.filter((r) => (r.savingsDrawn ?? 0) > 1).map((r) => r.year),
  }
}
