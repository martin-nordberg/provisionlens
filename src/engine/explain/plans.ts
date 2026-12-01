import type { BudgetLine } from '../../ledger/budget/BudgetLine.ts'
import type { Occurrence } from '../budget/expand.ts'
import type { EngineGoal } from '../goals/model.ts'
import { centsToDollars } from '../money/index.ts'
import type { YearRow } from '../sim/path.ts'
import type { ExplainLine, Explanation } from './explain.ts'

// Explain a number, for budget totals and goal projections [FR-UI-36]: the budget lines and occurrences behind a total,
// and how a goal's reserve was built: its starting balance, what was saved, growth, and what was paid from it.

/**
 * A budget total [FR-UI-36]: each line that falls in it, with its year's amount and how many times it falls. `inTotal`
 * says whether an occurrence's account or category belongs to the total. Cents in, dollars out.
 */
export function explainBudgetTotal(
  title: string,
  occurrences: readonly Occurrence[],
  lines: readonly Pick<BudgetLine, 'id' | 'description'>[],
  inTotal: (o: Occurrence) => boolean,
): Explanation {
  const byLine = new Map<string, { cents: number; count: number }>()
  for (const o of occurrences) {
    if (!inTotal(o)) continue
    const b = byLine.get(o.lineId) ?? { cents: 0, count: 0 }
    b.cents += o.amount
    b.count++
    byLine.set(o.lineId, b)
  }
  const rows: ExplainLine[] = [...byLine]
    .map(([id, b]) => ({
      label: (lines.find((l) => (l.id as string) === id)?.description as string | undefined) || 'Line',
      value: centsToDollars(b.cents),
      note: `${b.count} time${b.count === 1 ? '' : 's'} in the year`,
    }))
    .sort((a, b) => b.value - a.value)
  const total = rows.reduce((t, l) => t + l.value, 0)
  return {
    title,
    value: total,
    sections: [{ title: 'Budget lines', lines: rows, total: { label: 'Year’s total', value: total }, additive: true }],
  }
}

/**
 * A goal's reserve at the start of a year [FR-UI-36]: its starting balance, plus each year's saving and growth, less
 * what it paid, on one path's rows (nominal dollars).
 */
export function explainGoalReserve(goal: EngineGoal, rows: readonly YearRow[], year: number): Explanation {
  let start = goal.startReserve
  let saved = 0
  let grew = 0
  let paid = 0
  const years: ExplainLine[] = []
  for (const r of rows) {
    if (r.year >= year) break
    const g = r.goals?.[goal.index]
    if (!g) continue
    const growth = g.reserve - start - g.contributed + g.fromReserve
    saved += g.contributed
    grew += growth
    paid += g.fromReserve
    if (g.contributed > 0.5 || g.fromReserve > 0.5)
      years.push({ label: String(r.year), value: g.reserve, note: `saved ⟦${g.contributed}⟧, paid ⟦${g.fromReserve}⟧` })
    start = g.reserve
  }
  const value = goal.startReserve + saved + grew - paid
  return {
    title: `${goal.name}: reserve at the start of ${year}`,
    value,
    sections: [
      {
        title: 'How it was built',
        lines: [
          { label: 'Starting balance set aside', value: goal.startReserve },
          { label: 'Saved toward it', value: saved },
          { label: 'Growth with its account', value: grew },
          { label: 'Paid from it', value: -paid },
        ],
        total: { label: 'Reserve', value },
        additive: true,
      },
      ...(years.length
        ? [
            {
              title: 'Year by year (reserve at each year’s end)',
              lines: years,
              total: { label: 'Reserve', value },
              additive: false,
            },
          ]
        : []),
    ],
  }
}
