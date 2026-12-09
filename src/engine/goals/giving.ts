import type { EngineHousehold } from '../../schema/model.ts'
import { prepare } from '../model/prepare.ts'
import { fraKey } from '../recommend/claims.ts'
import { runDeterministic } from '../sim/deterministic.ts'

// Gift bunching [FR-GOAL-26, D: OQ-BLD-29]: the same yearly gifts, deducted every year or N years at a time (to a
// donor-advised fund), through the tax engine's itemized-deduction logic (FR-TAX-6): in a bunched year the gifts
// together beat the standard deduction, and in the years between the standard deduction applies. Only the timing of the
// deduction differs; the gifts and the household's cash are the same. Compared on the plan's mean path over the
// goal's years.

export interface BunchingRow {
  years: number
  /** Income taxes over the goal's years (today's dollars). */
  tax: number
  /** Taxes saved against deducting every year. */
  saved: number
  itemizingYears: number[]
}

export function bunchingComparison(
  file: EngineHousehold,
  scenarioId: string,
  goalId: string,
  options: readonly number[] = [1, 2, 3, 4, 5],
): BunchingRow[] {
  const run = (n: number) => {
    const f: EngineHousehold = {
      ...file,
      scenarios: file.scenarios.map((s) =>
        s.id === scenarioId
          ? { ...s, goals: s.goals.map((g) => (g.id === goalId ? { ...g, bunching: { years: n } } : g)) }
          : s,
      ),
    }
    const prep = prepare(f, scenarioId)
    const g = prep.goals.find((x) => x.id === goalId)
    if (!g || g.firstNeedYear === null) return { tax: 0, itemizing: [] as number[] }
    const rows = runDeterministic(prep, fraKey(prep)).rows!.filter(
      (r) => r.year >= g.firstNeedYear! && r.year <= g.lastNeedYear!,
    )
    return {
      tax: rows.reduce((t, r) => t + (r.federalTax + r.stateTax) / r.price, 0),
      itemizing: rows.filter((r) => r.itemizing).map((r) => r.year),
    }
  }
  const out = options.map((n) => ({ n, ...run(n) }))
  const yearly = out.find((o) => o.n === 1)?.tax ?? out[0]!.tax
  return out.map((o) => ({ years: o.n, tax: o.tax, saved: yearly - o.tax, itemizingYears: o.itemizing }))
}
