import { oneTimeToGoals } from '@/engine/goals/convert.ts'
import { migrations } from '@/schema/migrations.ts'
import { CURRENT_SCHEMA_VERSION, type EngineHousehold, PlanDocument } from '@/schema/model.ts'

/**
 * An engine fixture (YAML, no ledger) as a stored plan [P15.2, P15.3, P15.6]: its accounts, debts, annuities and
 * streams become planned entries that keep their facts (an included one stores no flag, as migration writes it), the
 * home's mortgage a planned debt of kind `mortgage`, no pay stores no salary (P15.7), and one-time costs are goals
 * (P15.8), and entered spending is each planning group's own amount with spending changes (P15.10). For tests of the
 * document store
 * and the .plens file, which hold `PlanDocument`s.
 */
export function asPlanDocument(engine: EngineHousehold): PlanDocument {
  const raw = structuredClone(engine) as unknown as {
    scenarios: {
      debts: Record<string, unknown>[]
      home?: { mortgage?: Record<string, unknown> }
      income: { annuities: Record<string, unknown>[]; streams: Record<string, unknown>[] }
      work: Record<string, { salary?: number }>
    }[]
  }
  engine.scenarios.forEach((e, i) => {
    const one = oneTimeToGoals(e.expenses, new Set(e.goals.map((g) => g.id)), e.goals.length)
    Object.assign(raw.scenarios[i]!, {
      goals: [...e.goals, ...one.goals],
      expenses: { ...e.expenses, items: one.items, discretionary: one.discretionary },
    })
  })
  for (const s of raw.scenarios) {
    for (const e of [...s.income.annuities, ...s.income.streams]) if (e.included === true) delete e.included
    for (const w of Object.values(s.work)) if (w.salary === 0) delete w.salary
    const m = s.home?.mortgage
    if (!m || !s.home) continue
    delete s.home.mortgage
    s.debts.push({ id: 'mortgage', label: 'Mortgage', kind: 'mortgage', refinances: [], ...m })
  }
  // Entered spending becomes each group's own amount and spending changes, as migration step 10 writes it (P15.10).
  const spending = migrations[10]!(raw as unknown as Record<string, unknown>, [])
  return PlanDocument.parse({ ...spending, schemaVersion: CURRENT_SCHEMA_VERSION })
}
