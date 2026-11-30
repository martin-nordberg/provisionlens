import type { Pattern } from '../../ledger/budget/pattern.ts'
import type { Months } from '../../ledger/budget/rollup.ts'
import { type RoleId, roleCatalog, type TaxMeaning } from '../../ledger/roles/catalog.ts'
import { clampedDay, dayToIso } from './calendar.ts'
import type { ExpandLine, Occurrence } from './expand.ts'

// Percentage lines [FR-BUD-6, FR-BUD-22, D: OQ-BUD-16]: a share of gross or net income, month by month. The budget
// uses budgeted income; tracking against actuals uses actual income (percentageTarget). Gross income is what roles
// count toward it (wages, bonus, self-employment income); net income is gross less the taxes taken from it (withholding,
// payroll and estimated taxes), as in the after-tax income report (P4.5). Only account lines count toward the base:
// a category line's accounts may have different roles. Percentage lines never count toward a base themselves.

type PercentagePattern = Extract<Pattern, { kind: 'percentage' }>

const taxesOnIncome: ReadonlySet<TaxMeaning> = new Set([
  'withheld-federal',
  'withheld-state',
  'social-security-tax',
  'medicare-tax',
  'self-employment-tax',
  'estimated-federal',
  'estimated-state',
])

export interface IncomeBase {
  gross: Months
  net: Months
}

/** Gross and net income by month from amounts on accounts, given each account's role. */
export function incomeBase(
  amounts: readonly Pick<Occurrence, 'acctId' | 'month' | 'amount'>[],
  roleOf: ReadonlyMap<string, string>,
): IncomeBase {
  const gross = Array.from({ length: 12 }, () => 0)
  const taxes = Array.from({ length: 12 }, () => 0)
  for (const o of amounts) {
    const role = o.acctId ? roleCatalog[roleOf.get(o.acctId) as RoleId] : undefined
    if (!role) continue
    if (role.budget.countsToward.includes('gross-income')) gross[o.month - 1]! += o.amount
    else if (taxesOnIncome.has(role.tax)) taxes[o.month - 1]! += o.amount
  }
  return { gross, net: gross.map((g, i) => g - taxes[i]!) }
}

/** A percentage of a base, month by month, rounded to the cent. */
export function percentageTarget(rate: number, base: Months): Months {
  return base.map((b) => Math.max(0, Math.round(rate * b)))
}

/** A percentage line's monthly occurrences, dated on its day (the month's last day by default). */
export function percentageOccurrences(line: ExpandLine, year: number, base: IncomeBase): Occurrence[] {
  const p = line.pattern as PercentagePattern
  const target = line.acctId ? { acctId: line.acctId as string } : { acctCtgId: line.acctCtgId as string }
  return percentageTarget(p.rate, p.base === 'gross-income' ? base.gross : base.net).flatMap((amount, i) =>
    amount === 0
      ? []
      : [{ lineId: line.id, date: dayToIso(clampedDay(year, i + 1, p.day ?? 31)), month: i + 1, amount, ...target }],
  )
}
