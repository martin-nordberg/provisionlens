import type { Prepared } from '../model/prepare.ts'
import { dollarsToCents } from '../money/index.ts'
import { expectedFactor } from './model.ts'

// Goals in a year's budget [P15.8, Q12 in docs/unification.md, FR-BUD-24]: when a year's budget is started, each goal
// that spends that year is offered as a one-time line linked to it, at its expected cost that year (its growth at the
// mean rates) and in the month it falls due. The plan counts a linked line as the goal's spending, not the budget's.

export interface GoalSpending {
  goalId: string
  name: string
  kind: string
  /** The expected cost in that year's dollars, in cents. */
  cents: number
  /** 1–12. */
  month: number
}

/** The role whose expense account a goal's line goes on by default. */
export const GOAL_LINE_ROLE: Readonly<Record<string, string>> = {
  'home-project': 'home-maintenance',
  'repair-reserve': 'home-maintenance',
  'aging-in-place': 'home-maintenance',
  college: 'tuition',
  k12: 'tuition',
  'adult-education': 'tuition',
  'giving-pledge': 'charitable-giving',
  'adult-children': 'gifts-to-people',
  trip: 'discretionary',
  'travel-phase': 'discretionary',
  'major-purchase': 'discretionary',
}

/** The goals that spend in `year`, with what each is expected to cost then. */
export function goalSpendingIn(prep: Prepared, year: number): GoalSpending[] {
  const yi = year - prep.baseYear
  if (yi < 0) return []
  const mean = prep.scenario.assumptions.inflation.mean
  const spread = prep.scenario.healthcare.medicalInflationSpread
  const out: GoalSpending[] = []
  for (const g of prep.goals) {
    const need = g.needs[yi] ?? 0
    if (need <= 0) continue
    const cents = dollarsToCents(need * expectedFactor(g.growth, yi, mean, spread))
    const startYear = g.dateYM === null ? null : Math.floor(g.dateYM / 12)
    const month =
      g.occurrenceMonth !== null
        ? g.occurrenceMonth + 1
        : startYear === year && g.dateYM !== null
          ? (g.dateYM % 12) + 1
          : 1
    out.push({ goalId: g.id, name: g.name, kind: g.kind, cents, month })
  }
  return out
}
