import type { BudgetLineBody } from '../../ledger/budget/BudgetLine.ts'
import type { SeasonalProfile } from '../../ledger/budget/pattern.ts'
import { type Months, zeroMonths } from '../../ledger/budget/rollup.ts'
import { clampedDay, dayToIso, isoToDay, monthOf, shiftWeekend, toDay } from './calendar.ts'
import { type LoanState, loanPaymentOccurrences } from './loanPayment.ts'
import { recurringOccurrences } from './patterns.ts'
import { incomeBase, percentageOccurrences } from './percentage.ts'
import { findProfile, splitCents } from './profiles.ts'

// Calendar expansion [FR-BUD-11, NFR-SIM-5]: each line becomes dated occurrences for its year, in integer cents. The
// budget engine works in cents throughout, like the ledger (NFR-ARCH-12); only the plan link converts to dollars.

/** A line as the engine needs it: its target and pattern, with an id to report occurrences by. */
export type ExpandLine = Pick<BudgetLineBody, 'acctId' | 'acctCtgId' | 'vndrId' | 'pattern'> & { id: string }

export interface Occurrence {
  lineId: string
  /** ISO date. */
  date: string
  /** 1–12. */
  month: number
  /** Integer cents in the line's normal direction. */
  amount: number
  /** The account or category the amount is on (a loan payment's interest is on the loan's interest account). */
  acctId?: string
  acctCtgId?: string
  /** A loan payment's two parts (P7.3). */
  part?: 'principal' | 'interest'
}

export interface ExpandOptions {
  /** The budget's own seasonal profiles, beside the built-in ones. */
  profiles?: readonly SeasonalProfile[]
  /** Each account's role, for percentage lines' income base. */
  roles?: ReadonlyMap<string, string>
  /** Each loan account's state, for loan-payment lines (loanStates). */
  loans?: ReadonlyMap<string, LoanState>
}

/** The occurrences of one calendar-pattern line (recurring, seasonal, one-time, irregular) in a year. */
export function expandCalendarLine(line: ExpandLine, year: number, opts: ExpandOptions = {}): Occurrence[] {
  const p = line.pattern
  const target = line.acctId ? { acctId: line.acctId as string } : { acctCtgId: line.acctCtgId as string }
  const at = (day: number, amount: number): Occurrence => ({
    lineId: line.id,
    date: dayToIso(day),
    month: monthOf(day),
    amount,
    ...target,
  })
  const jan1 = toDay(year, 1, 1)
  const dec31 = toDay(year, 12, 31)
  switch (p.kind) {
    case 'recurring':
      return recurringOccurrences(p, jan1, dec31).map((o) => at(o.day, o.amount))
    case 'one-time': {
      const day = isoToDay(p.date)
      return day >= jan1 && day <= dec31 ? [at(day, p.amount)] : []
    }
    case 'seasonal': {
      const weights = p.profile !== undefined ? findProfile(p.profile, opts.profiles)?.weights : undefined
      const months = p.monthly ?? splitCents(p.annual ?? 0, weights ?? Array(12).fill(1))
      return months.flatMap((amount, i) => {
        if (amount === 0) return []
        const day = shiftWeekend(clampedDay(year, i + 1, p.day ?? 1), p.shift)
        // A shifted date stays in its month's budget even when it crosses the year's ends.
        return [{ ...at(Math.min(Math.max(day, jan1), dec31), amount), month: i + 1 }]
      })
    }
    case 'irregular':
      // Spread evenly by month, dated the 1st: the monthly share of an annual total (FR-BUD-20).
      return splitCents(p.annual, Array(12).fill(1)).flatMap((amount, i) =>
        amount === 0 ? [] : [at(toDay(year, i + 1, 1), amount)],
      )
    default:
      return []
  }
}

/** Monthly totals of occurrences. */
export function monthlyTotals(occurrences: readonly Occurrence[]): Months {
  const m = zeroMonths()
  for (const o of occurrences) m[o.month - 1]! += o.amount
  return m
}

export interface ExpandedBudget {
  occurrences: Occurrence[]
  /** Monthly totals per line. */
  byLine: Map<string, Months>
  /** Monthly totals per account or category the amounts are on: the rollup's input (src/ledger/budget/rollup.ts). */
  byTarget: Map<string, Months>
}

/** Groups occurrences into per-line and per-target monthly totals. */
export function summarize(occurrences: Occurrence[]): ExpandedBudget {
  const byLine = new Map<string, Months>()
  const byTarget = new Map<string, Months>()
  const add = (map: Map<string, Months>, key: string, o: Occurrence) => {
    let m = map.get(key)
    if (!m) {
      m = zeroMonths()
      map.set(key, m)
    }
    m[o.month - 1]! += o.amount
  }
  for (const o of occurrences) {
    if (o.part !== 'interest') add(byLine, o.lineId, o)
    add(byTarget, (o.acctId ?? o.acctCtgId) as string, o)
  }
  return { occurrences, byLine, byTarget }
}

/**
 * Expands a year's budget: every line's occurrences, and their monthly totals. Calendar lines and loan payments come
 * first; percentage lines then take their base from the income and taxes those budget.
 */
export function expandBudget(lines: readonly ExpandLine[], year: number, opts: ExpandOptions = {}): ExpandedBudget {
  const first = lines.flatMap((l) =>
    l.pattern.kind === 'loan-payment'
      ? loanPaymentOccurrences(l, year, opts.loans?.get(l.acctId as string))
      : l.pattern.kind === 'percentage'
        ? []
        : expandCalendarLine(l, year, opts),
  )
  const percentages = lines.filter((l) => l.pattern.kind === 'percentage')
  if (percentages.length === 0) return summarize(first)
  const base = incomeBase(first, opts.roles ?? new Map())
  return summarize([...first, ...percentages.flatMap((l) => percentageOccurrences(l, year, base))])
}
