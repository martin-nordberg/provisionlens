// The home from its account [P15.4, U2, FR-ROLE-5, FR-LED-9, FR-BUD-23]: a scenario's home linked to the ledger's
// `primary-home` account takes its value from the account's balance (kept current with Revalue) and its basis from the
// account's cost-basis attribute; when the scenario's spending comes from the budget, its property tax, insurance and
// upkeep come from the budget's ongoing lines on those roles (`homeCosts`), which the engine grows with inflation
// and stops at a sale. The scenario keeps appreciation, the sale plan, replacement-cost cuts, entered costs (used when
// spending isn't from the budget) and overrides. A planned home, with no account yet, keeps its own value and basis.
import type { HomeOverrideT, PlanScenarioT, ScenarioT } from '../../schema/model.ts'
import { type HomeCostKey, homeCosts } from '../budget/toPlan.ts'
import { centsToDollars } from '../money/index.ts'
import { goalLinks } from './goalsFromLedger.ts'
import type { LedgerFacts } from './ledgerFacts.ts'

type EngineHome = Omit<NonNullable<ScenarioT['home']>, 'mortgage'>
type Facts = Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf' | 'budget'>

/** What the ledger says about the home. */
export type HomeFacts = {
  acctId: string
  name: string
  /** In dollars, at the end of the day before the base date. */
  value: number
  /** The ledger's date for the value (YYYY-MM-DD). */
  asOfDate: string
  /** The account's cost basis in dollars, when it has one. */
  basis?: number
}

/** The ledger's `primary-home` account (the role allows one), or null. */
export function homeFacts(facts: Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf'>): HomeFacts | null {
  const a = facts.accounts.find((x) => x.role === 'primary-home' && x.acctType === 'ASSET')
  if (!a) return null
  const basis = (a.roleAttrs as Record<string, unknown> | undefined)?.costBasis
  return {
    acctId: a.id as string,
    name: (a.name as string | undefined) ?? (a.id as string),
    value: centsToDollars(Math.max(0, facts.balances.get(a.id as string) ?? 0)),
    asOfDate: facts.asOf,
    ...(typeof basis === 'number' ? { basis: centsToDollars(basis) } : {}),
  }
}

/** The budget's home costs (null without a budget, or for the reference join of a plan with entered spending, before schema 11). */
export function budgetHomeCosts(
  s: { expensesFrom?: 'entered' | 'budget' } & Partial<Pick<PlanScenarioT, 'goals'>>,
  budget: LedgerFacts['budget'],
): Record<HomeCostKey, number> | null {
  if (s.expensesFrom === 'entered' || !budget) return null
  // A goal's lines (its spending, or an earmark it owns) aren't the home's costs (P15.8).
  const links = goalLinks({ goals: s.goals ?? [] })
  return homeCosts(budget.year1, {
    typeOf: (t) => budget.types.get(t),
    roleOf: (t) => budget.roles.get(t),
    propertyOf: (t) => budget.propertyOf?.get(t),
    goalIds: links.goalIds,
    goalEarmarks: links.earmarks,
  })
}

/** A scenario's home with where its facts come from. */
export type PlanHomeView = {
  /** The home as the engine sees it (without its mortgage); null when its account is gone. */
  home: EngineHome | null
  /** The account behind it; absent for a planned home. */
  ledger?: HomeFacts
  /** The budget's costs, for a linked home (absent without a budget). */
  budgetCosts?: Record<HomeCostKey, number>
  /** The facts this scenario overrides, as `value`, `basis` or `costs.<key>`. */
  overridden: string[]
}

const keys: HomeCostKey[] = ['propertyTax', 'insurance', 'maintenance']

function overriddenOf(o: HomeOverrideT | undefined): string[] {
  if (!o) return []
  return [
    ...(o.value !== undefined ? ['value'] : []),
    ...(o.basis !== undefined ? ['basis'] : []),
    ...keys.filter((k) => o.costs?.[k] !== undefined).map((k) => `costs.${k}`),
  ]
}

/** The scenario's home with its sources; null when the scenario has no home. */
export function planHomeView(
  s: Pick<PlanScenarioT, 'home'> & { expensesFrom?: 'entered' | 'budget' } & Partial<Pick<PlanScenarioT, 'goals'>>,
  facts: Facts,
): PlanHomeView | null {
  const h = s.home
  if (!h) return null
  const { ledgerAcctId, override, value, basis, ...kept } = h
  if (!ledgerAcctId) return { home: { ...kept, value: value ?? 0, basis: basis ?? 0 }, overridden: [] }
  const ledger = homeFacts(facts)
  if (!ledger || ledger.acctId !== ledgerAcctId) return { home: null, overridden: [] }
  const budgetCosts = budgetHomeCosts(s, facts.budget)
  const costs = budgetCosts ? Object.fromEntries(keys.map((k) => [k, override?.costs?.[k] ?? budgetCosts[k]])) : h.costs
  return {
    home: {
      ...kept,
      value: override?.value ?? ledger.value,
      basis: override?.basis ?? ledger.basis ?? 0,
      costs: costs as EngineHome['costs'],
    },
    ledger,
    ...(budgetCosts ? { budgetCosts } : {}),
    overridden: overriddenOf(override),
  }
}

/** The engine's home: the view's, with the mortgage from the debts. */
export function assembleHome(
  s: Pick<PlanScenarioT, 'home'> & { expensesFrom?: 'entered' | 'budget' } & Partial<Pick<PlanScenarioT, 'goals'>>,
  facts: Facts,
  mortgage: NonNullable<ScenarioT['home']>['mortgage'],
): ScenarioT['home'] {
  const home = planHomeView(s, facts)?.home
  if (!home) return undefined
  return { ...home, ...(mortgage ? { mortgage } : {}) }
}
