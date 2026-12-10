// The plan the engine runs [P15.2, Q24 in docs/unification.md, FR-LED-5, FR-LED-6, FR-BUD-23]: the stored
// `PlanDocument` holds links, assumptions, planned entries and overrides; `assemblePlan` fills in the ledger's facts
// and returns the engine's input, `EngineHousehold`. It is the only bridge between the two shapes: every engine call
// in the app (the worker pool, the Consoles, Results, Compare, goals) runs on its output. Pure.
//
// What it fills in so far:
// - accounts: every ledger account in a modeled role, with the ledger's balance unless the scenario overrides it, and
//   the scenario's planned accounts (`planAccountRows`);
// - the home: the `primary-home` account's value and basis, and its costs from the budget (`assembleHome`, P15.4);
// - income: pension and annuity accounts with their payout facts, other-income accounts with a yearly amount, and the
//   scenario's planned income (`assembleIncome`, P15.6);
// - work: salary and saving from pay from the paycheck templates, unless the scenario sets them (`assembleWork`, P15.7);
// - goals: saving from the budget as a fixed yearly amount, and an earmark's balance as a goal's starting point; a
//   goal's budget lines are its own, not spending (`assembleGoals`, P15.8);
// - other real estate: every `other-real-estate` account, value and basis from it, costs and rent from the budget
//   (`assembleRealEstate`, P15.5);
// - debts and the home's mortgage: every loan account, with the ledger's balance and its role's rate, payment and
//   kind unless the scenario overrides them, and the scenario's planned debts (`assembleDebts`, P15.3);
// - spending: for a scenario that takes it from the budget, the budgets for years 1 and 2 as its expense items, with
//   the scenario's dated spending changes on top (`applySpendingChanges`, P15.9); the stored items stay, for switching
//   back.
import type { EngineHousehold, PlanDocument, PlanScenarioT, ScenarioT } from '../../schema/model.ts'
import { ENGINE_SCHEMA_VERSION } from '../../schema/model.ts'
import { applySpendingChanges } from '../budget/spending.ts'
import { accountExcludedBecause, type BudgetPlan, budgetPlanTagged, splitByLever } from '../budget/toPlan.ts'
import { assembleDebts } from './debtsFromLedger.ts'
import { scenarioAccountsFromLedger } from './fromLedger.ts'
import { assembleGoals, goalLinks } from './goalsFromLedger.ts'
import { assembleHome } from './homeFromLedger.ts'
import { assembleIncome } from './incomeFromLedger.ts'
import type { BudgetFacts, LedgerFacts } from './ledgerFacts.ts'
import { assembleWork } from './payFromLedger.ts'
import { assembleRealEstate } from './realEstateFromLedger.ts'

/** A scenario's spending from the budget, with its spending changes applied, and the changes left out, with why. */
export type SpendingPlan = BudgetPlan & { ignoredChanges: { index: number; reason: string }[] }

/**
 * The budget's expense items for a scenario, from years 1 and 2 [FR-BUD-23], with the scenario's dated spending
 * changes applied (P15.9); null without a budget.
 */
export function budgetPlanFor(
  s: Pick<PlanScenarioT, 'assumptions' | 'home'> &
    Partial<Pick<PlanScenarioT, 'goals' | 'spendingChanges'>> & { modeledProperties?: ReadonlySet<string> },
  budget: BudgetFacts | null,
  /** False for the reference join of plans before schema 6, whose debts didn't come from the loan accounts. */
  debtsFromLoans = true,
  /** False for the reference join of plans before schema 7, whose home costs didn't come from the budget. */
  homeCostsFromBudget = true,
): SpendingPlan | null {
  if (!budget) return null
  const links = goalLinks({ goals: s.goals ?? [] })
  const ctx = {
    typeOf: (t: string) => budget.types.get(t),
    roleOf: (t: string) => budget.roles.get(t),
    inflation: s.assumptions.inflation.mean,
    debtsFromLoans,
    homeCostsFromBudget,
    propertyOf: (t: string) => budget.propertyOf?.get(t),
    realEstate: s.modeledProperties ?? new Set<string>(),
    goalIds: links.goalIds,
    goalEarmarks: links.earmarks,
    splitAccounts: new Set(
      (s.spendingChanges ?? []).flatMap((c) => (c.included && c.ledgerAcctId ? [c.ledgerAcctId] : [])),
    ),
  }
  const hasHome = s.home !== undefined
  const base = budgetPlanTagged(budget.year1, budget.year2, ctx, hasHome)
  const { tagged, ignored } = applySpendingChanges(base.tagged, s.spendingChanges ?? [], {
    roleOf: ctx.roleOf,
    excludedBecause: (id) => accountExcludedBecause(id, ctx, hasHome),
  })
  return { ...splitByLever(tagged), excluded: base.excluded, ignoredChanges: ignored }
}

/** One scenario as the engine sees it. */
export function assembleScenario(
  s: PlanScenarioT,
  facts: LedgerFacts,
  /** For the reference join of schema 6 (`legacyAssembleV6`): the budget's home lines as before P15.4. */
  legacy?: { homeCostsFromBudget?: false; incomeFromLedger?: false; workFromLedger?: false },
): ScenarioT {
  const accounts = scenarioAccountsFromLedger(s, facts)
  const { debts, mortgage } = assembleDebts(s, facts)
  const home = assembleHome(s, facts, mortgage)
  const realEstate = assembleRealEstate(s, facts)
  const modeled = new Set(realEstate.flatMap((p) => (p.ledgerAcctId ? [p.ledgerAcctId] : [])))
  const plan =
    s.expensesFrom === 'budget'
      ? budgetPlanFor(
          {
            assumptions: s.assumptions,
            home: s.home,
            goals: s.goals,
            spendingChanges: s.spendingChanges,
            modeledProperties: modeled,
          },
          facts.budget,
          true,
          legacy?.homeCostsFromBudget ?? true,
        )
      : null
  const expenses = plan ? { ...s.expenses, items: plan.items, discretionary: plan.discretionary } : s.expenses
  const { home: _, spendingChanges: _changes, ...rest } = s
  // Before schema 8 (the reference join), income was the plan's own, with no ledger accounts behind it.
  const income =
    legacy?.incomeFromLedger === false
      ? assembleIncome({ income: s.income, ledgerAccounts: 'linked' }, facts)
      : assembleIncome(s, facts)
  // Before schema 9 (the reference join), pay was the plan's own, with no paycheck templates behind it.
  const work =
    legacy?.workFromLedger === false
      ? assembleWork({ work: s.work, ledgerAccounts: 'linked' }, { accounts: [], budget: null })
      : assembleWork(s, facts)
  const goals = assembleGoals(s, facts)
  return { ...rest, accounts, debts, realEstate, income, work, expenses, goals, ...(home ? { home } : {}) }
}

/** The engine's input: the stored plan with the ledger's facts filled in. */
export function assemblePlan(doc: PlanDocument, facts: LedgerFacts): EngineHousehold {
  return {
    schemaVersion: ENGINE_SCHEMA_VERSION,
    household: doc.household,
    scenarios: doc.scenarios.map((s) => assembleScenario(s, facts)),
  }
}
