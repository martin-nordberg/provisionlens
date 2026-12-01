import type { DebtT, GoalT, ScenarioT } from '../../../schema/model.ts'
import { levelPayment } from '../../building/loans.ts'
import { formatYM, parseYM, type YM, ymYear } from '../../core/dates.ts'

// Home projects and the repair reserve [FR-GOAL-17, FR-GOAL-18, FR-GOAL-31, D: OQ-BLD-25]:
// - A home project (a renovation, an addition, or aging-in-place changes) is a cost at a date, paid from savings (in
//   retirement, through withdrawals) and optionally partly with a home equity loan that joins the debts. A chosen
//   share of the cost (none by default) is added to the home's value.
// - A repair reserve lists components with a replacement cost, a life and the year each was last replaced. Each falls
//   due every life after that, while the home is owned (until its planned sale, or the goal's end). The reserve is
//   funded steadily, each component's cost over its life each working year, and spent as items fall due.

/** The year after which the home is no longer owned: the planned sale, else the goal's end (null: owned throughout). */
export function ownedUntil(g: GoalT, s: ScenarioT): YM | null {
  if (g.end) return parseYM(g.end)
  const sale = s.home?.sale
  return sale?.mode === 'planned' && sale.date ? parseYM(sale.date) - 1 : null
}

/** Each component's due years from the base year while the home is owned, and the reserve's needs by year. */
export function repairNeeds(g: GoalT, s: ScenarioT, baseYM: YM, endYear: number): Float64Array {
  const baseYear = ymYear(baseYM)
  const out = new Float64Array(Math.max(0, endYear - baseYear + 1))
  const until = ownedUntil(g, s)
  const last = Math.min(endYear, until === null ? endYear : ymYear(until))
  for (const c of g.repairs ?? []) {
    for (let y = c.lastReplaced + c.life; y <= last; y += c.life) if (y >= baseYear) out[y - baseYear]! += c.cost
  }
  return out
}

/** The reserve's steady yearly funding (today's dollars): each component's cost over its life. */
export function repairFunding(g: GoalT): number {
  return (g.repairs ?? []).reduce((t, c) => t + c.cost / c.life, 0)
}

/** A project's home equity loan, as a debt starting at the project's month. */
export function projectLoans(s: ScenarioT, baseYM: YM): DebtT[] {
  const out: DebtT[] = []
  const infl = s.assumptions.inflation.mean
  for (const g of s.goals) {
    const p = g.homeProject
    if (!g.included || !p || p.loanShare <= 0 || !g.date) continue
    const m = parseYM(g.date)
    if (m < baseYM) continue
    const grow = g.dollars === 'nominal' ? 1 : (1 + infl) ** (ymYear(m) - ymYear(baseYM))
    const balance = g.amount * p.loanShare * grow
    out.push({
      id: `${g.id}@${formatYM(m)}`,
      label: `${g.name} home equity loan`,
      kind: 'heloc',
      balance,
      asOf: formatYM(m),
      rate: p.rate,
      payment: levelPayment(balance, p.rate, p.termMonths),
      refinances: [],
    })
  }
  return out
}

/**
 * Value added to the home by projects: the month, the nominal amount (expected inflation), and the cost, which adds to
 * the home's basis as an improvement.
 */
export function projectValueAdds(s: ScenarioT, baseYM: YM): { month: YM; amount: number; cost: number }[] {
  const infl = s.assumptions.inflation.mean
  return s.goals
    .filter((g) => g.included && g.homeProject && g.homeProject.valueIncrease > 0 && g.date)
    .map((g) => {
      const m = parseYM(g.date!)
      const grow = g.dollars === 'nominal' ? 1 : (1 + infl) ** (ymYear(m) - ymYear(baseYM))
      return { month: m, amount: g.amount * g.homeProject!.valueIncrease * grow, cost: g.amount * grow }
    })
}
