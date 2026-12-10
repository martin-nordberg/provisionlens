import type { ExpenseItemT, GoalT, ScenarioT } from '../../schema/model.ts'

// ssmodel's one-time expenses and home sale plan as goals [FR-GOAL-40, D: OQ-BLD-32, NFR-TEST-8]: each one-time
// expense line becomes a goal paid when it falls due (a home project when its words say so, otherwise a major purchase),
// with the same amount, date, growth, survivor scaling, deduction and spending lever, so the plan's results are
// unchanged; a planned sale of the home becomes a downsizing goal that presents the sale plan as it is. ssmodel has no
// inheritance-funded items of its own (inheritances flow into accounts), so there is nothing else to map.
// Since P15.8 (U6) a one-time cost is always a goal: the stored plan refuses one-time lines, and test fixtures in the
// engine's shape convert theirs (`oneTimeToGoals`); the offer to convert went with it.

const HOME_WORDS = /\b(roof|repair|kitchen|bath|remodel|renovat|addition|hvac|siding|deck)/i

export const goalId = (label: string, i: number) =>
  `g-${
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'item'
  }-${i}`

/** The goal for one one-time expense line. */
export function goalFromExpense(e: ExpenseItemT, discretionary: boolean, i: number): GoalT {
  return {
    id: goalId(e.label, i),
    kind: HOME_WORDS.test(e.label) ? 'home-project' : 'major-purchase',
    name: e.label,
    amount: e.annual,
    dollars: 'today',
    date: e.start,
    index: e.indexing,
    priority: 5,
    importance: discretionary ? 'nice' : 'must',
    funding: [],
    contribution: { plan: 'none', period: 'month' },
    ...(e.deductible ? { deductible: e.deductible } : {}),
    perPerson: e.perPerson,
    spending: discretionary ? 'want' : 'need',
    included: e.included,
    ...(e.ledgerAcctId ? { notes: `From the expense line linked to ledger account ${e.ledgerAcctId}.` } : {}),
  }
}

export interface Conversion<S extends ScenarioT = ScenarioT> {
  scenario: S
  /** What became goals, in words. */
  converted: string[]
}

/**
 * The one-time expense lines as goals, and the lines left (P15.8): goal ids are new among `taken`. `included` false
 * keeps the new goals out of the plan (for a scenario whose spending came from the budget, which didn't use them).
 */
export function oneTimeToGoals(
  expenses: { items: readonly ExpenseItemT[]; discretionary: readonly ExpenseItemT[] },
  taken: ReadonlySet<string>,
  start: number,
  included = true,
): { goals: GoalT[]; items: ExpenseItemT[]; discretionary: ExpenseItemT[]; converted: string[] } {
  const goals: GoalT[] = []
  const converted: string[] = []
  const used = new Set(taken)
  let n = start
  const keep = (list: readonly ExpenseItemT[], discretionary: boolean) =>
    list.filter((e) => {
      if (!e.oneTime) return true
      let g = goalFromExpense(e, discretionary, n++)
      while (used.has(g.id)) g = { ...g, id: goalId(e.label, n++) }
      used.add(g.id)
      goals.push(included ? g : { ...g, included: false })
      converted.push(e.label)
      return false
    })
  const items = keep(expenses.items, false)
  const discretionary = keep(expenses.discretionary, true)
  return { goals, items, discretionary, converted }
}

/** Works on the engine's scenario (the stored plan has no expense lists since schema 11). */
export function convertToGoals<S extends ScenarioT>(s: S): Conversion<S> {
  const one = oneTimeToGoals(s.expenses, new Set(s.goals.map((g) => g.id)), s.goals.length)
  const converted = [...one.converted]
  const goals: GoalT[] = [...one.goals]
  let n = s.goals.length + goals.length
  const items = one.items
  const discretionaryItems = one.discretionary
  const sale = s.home?.sale
  if (
    sale?.mode === 'planned' &&
    sale.date &&
    !s.goals.some((g) => g.kind === 'downsizing' && g.downsize?.useSalePlan)
  ) {
    goals.push({
      id: goalId('home-sale', n++),
      kind: 'downsizing',
      name: sale.replacementCost > 0 ? 'Downsize' : 'Sell the home',
      amount: 0,
      dollars: 'today',
      date: sale.date,
      index: 'inflation',
      priority: 5,
      importance: 'must',
      funding: [],
      contribution: { plan: 'none', period: 'month' },
      perPerson: false,
      included: true,
      downsize: { replacementCost: sale.replacementCost, carryingCut: 0, rentAfter: 0, useSalePlan: true },
    })
    converted.push('the home sale plan')
  }
  return {
    scenario: {
      ...s,
      goals: [...s.goals, ...goals],
      expenses: { ...s.expenses, items, discretionary: discretionaryItems },
    },
    converted,
  }
}
