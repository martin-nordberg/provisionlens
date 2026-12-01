import type { GoalT, HouseholdT, ScenarioT } from '../../../schema/model.ts'
import { monthsActive } from '../../cashflow/expenses.ts'
import { parseYM, type YM, ymYear } from '../../core/dates.ts'

// Goals that shape retirement [FR-GOAL-21, FR-GOAL-30, FR-GOAL-33, FR-GOAL-34, FR-GOAL-35, D: OQ-BLD-33]:
// - A travel phase is extra yearly spending from the hand-off to retirement (or its own date) through its end,
//   stepping down to a share from a chosen age.
// - Downsizing sells the home at a date through ssmodel's sale plan, buying a smaller home (with lower carrying costs)
//   or moving to rent, and optionally moving to another state (residence changes the next January, FR-TAX-11).
// - A long-term care reserve is a target balance held from a date, not spent (it's spent only if a care cost is
//   planned as an expense).
// - Phased retirement and service years use the wage-pause machinery (./family.ts).

/** The household's hand-off to retirement: the later adult's planned retirement month, if any. */
export function handOffMonth(s: ScenarioT): YM | null {
  const ms = [s.work.person1.retireAt, s.work.person2.retireAt].filter((x): x is string => !!x).map(parseYM)
  return ms.length ? Math.max(...ms) : null
}

/** A travel phase's needs by year: the yearly amount, a share of it after the step-down month (base-date dollars). */
export function travelNeeds(g: GoalT, start: YM, end: YM | null, stepDown: YM | null, baseYM: YM, endYear: number) {
  const baseYear = ymYear(baseYM)
  const out = new Float64Array(Math.max(0, endYear - baseYear + 1))
  const last = end ?? endYear * 12 + 11
  const share = g.travel?.stepDownTo ?? 1
  for (let y = Math.max(baseYear, ymYear(start)); y <= Math.min(endYear, ymYear(last)); y++) {
    const from = Math.max(start, baseYM)
    if (stepDown === null) out[y - baseYear]! += (g.amount * monthsActive(y, from, last)) / 12
    else {
      const full = monthsActive(y, from, Math.min(last, stepDown - 1))
      const reduced = monthsActive(y, Math.max(from, stepDown), last)
      out[y - baseYear]! += (g.amount * (full + reduced * share)) / 12
    }
  }
  return out
}

/**
 * The scenario with a downsizing goal applied [FR-GOAL-34]: a planned sale of the home at the goal's date with its
 * replacement cost and cut carrying costs, a rent line after moving to rent, and any move to another state.
 */
export function applyDownsizing(s: ScenarioT, hh: HouseholdT): { scenario: ScenarioT; moves: HouseholdT['moves'] } {
  const g = s.goals.find((x) => x.included && x.kind === 'downsizing' && x.downsize && x.date)
  if (!g || !s.home || g.downsize!.useSalePlan) return { scenario: s, moves: hh.moves }
  const d = g.downsize!
  const home = {
    ...s.home,
    sale: { ...s.home.sale, mode: 'planned' as const, date: g.date!, replacementCost: d.replacementCost },
    replacementCostCuts: { propertyTax: d.carryingCut, insurance: d.carryingCut, maintenance: d.carryingCut },
  }
  const items =
    d.rentAfter > 0
      ? [
          ...s.expenses.items,
          {
            label: `${g.name}: rent`,
            annual: d.rentAfter,
            start: g.date!,
            indexing: 'inflation' as const,
            oneTime: false,
            perPerson: false,
            included: true,
          },
        ]
      : s.expenses.items
  const moves = d.state ? [...hh.moves, { date: g.date!, state: d.state }] : hh.moves
  return { scenario: { ...s, home, expenses: { ...s.expenses, items } }, moves }
}

/** A reserve target's amount (base-date dollars) and the year it should be reached. */
export function reserveTarget(g: GoalT, date: YM | null): { amount: number; year: number } | null {
  if (!g.reserveTarget || date === null) return null
  return { amount: g.amount, year: ymYear(date) }
}
