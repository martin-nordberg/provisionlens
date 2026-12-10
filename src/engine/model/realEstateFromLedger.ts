// Other real estate from its accounts [P15.5, U2, Q4, Q21, FR-ROLE-5]: every account in the `other-real-estate` role is
// a property in the plan (unless the scenario takes only the accounts it links). Its value is the account's balance
// the day before the base date and its basis the account's cost basis; with spending from the budget, its costs and
// rent are the budget's ongoing lines linked to it (`propertyFlows`). The scenario keeps appreciation, the sale plan,
// where the proceeds go, and overrides; a planned property (no account yet) keeps its own facts.
import type { PlanRealEstateT, PlanScenarioT, RealEstateOverrideT, RealEstateT } from '../../schema/model.ts'
import { PlanRealEstate } from '../../schema/model.ts'
import { propertyFlows } from '../budget/toPlan.ts'
import { centsToDollars } from '../money/index.ts'
import { goalLinks } from './goalsFromLedger.ts'
import type { LedgerFacts } from './ledgerFacts.ts'

type Facts = Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf' | 'budget'>

/** What the ledger says about a property. */
export type PropertyFacts = {
  acctId: string
  name: string
  /** In dollars, at the end of the day before the base date. */
  value: number
  asOfDate: string
  basis?: number
}

/** What the budget says about a property's year 1, when the scenario's spending comes from it. */
export type PropertyBudget = { propertyTax: number; otherCosts: number; rent: number }

export type PlanRealEstateRow = {
  /** The property as the engine sees it; null when the scenario leaves it out. */
  property: RealEstateT | null
  /** The scenario's entry (its index in `realEstate`), or null for an account it doesn't mention yet. */
  storedIndex: number | null
  ledger?: PropertyFacts
  budget?: PropertyBudget
  overridden: (keyof RealEstateOverrideT)[]
  entry?: PlanRealEstateT
}

/** The ledger's `other-real-estate` accounts. */
export function propertyFacts(facts: Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf'>): PropertyFacts[] {
  return facts.accounts
    .filter((a) => a.role === 'other-real-estate' && a.acctType === 'ASSET')
    .map((a) => {
      const basis = (a.roleAttrs as Record<string, unknown> | undefined)?.costBasis
      return {
        acctId: a.id as string,
        name: (a.name as string | undefined) ?? (a.id as string),
        value: centsToDollars(Math.max(0, facts.balances.get(a.id as string) ?? 0)),
        asOfDate: facts.asOf,
        ...(typeof basis === 'number' ? { basis: centsToDollars(basis) } : {}),
      }
    })
}

/** A property's year-1 costs and rent from the budget (undefined without one, or with entered spending before schema 11). */
export function propertyBudget(
  s: { expensesFrom?: 'entered' | 'budget' } & Partial<Pick<PlanScenarioT, 'goals'>>,
  budget: LedgerFacts['budget'],
  acctId: string,
): PropertyBudget | undefined {
  if (s.expensesFrom === 'entered' || !budget) return undefined
  const links = goalLinks({ goals: s.goals ?? [] })
  const ctx = {
    typeOf: (t: string) => budget.types.get(t),
    roleOf: (t: string) => budget.roles.get(t),
    propertyOf: (t: string) => budget.propertyOf?.get(t),
    goalIds: links.goalIds,
    goalEarmarks: links.earmarks,
  }
  return propertyFlows(budget.year1, ctx, acctId)
}

const keysOf = (o: RealEstateOverrideT | undefined) =>
  (Object.keys(o ?? {}) as (keyof RealEstateOverrideT)[]).filter((k) => o?.[k] !== undefined)

/** A blank entry's scenario settings: appreciation and no sale. */
const defaults = () => PlanRealEstate.parse({ label: 'x', value: 0 })

function linkedRow(
  entry: PlanRealEstateT | undefined,
  i: number | null,
  ledger: PropertyFacts,
  s: { expensesFrom?: 'entered' | 'budget' } & Partial<Pick<PlanScenarioT, 'goals'>>,
  facts: Facts,
): PlanRealEstateRow {
  const budget = propertyBudget(s, facts.budget, ledger.acctId)
  const o = entry?.override ?? {}
  const e = entry ?? defaults()
  const property: RealEstateT | null =
    entry?.included === false
      ? null
      : {
          id: entry?.id ?? ledger.acctId,
          label: entry?.label ?? ledger.name,
          ledgerAcctId: ledger.acctId,
          value: o.value ?? ledger.value,
          basis: o.basis ?? ledger.basis ?? 0,
          appreciation: e.appreciation,
          propertyTax: o.propertyTax ?? budget?.propertyTax ?? 0,
          otherCosts: o.otherCosts ?? budget?.otherCosts ?? 0,
          rent: o.rent ?? budget?.rent ?? 0,
          sale: e.sale,
          ...(e.proceedsTo ? { proceedsTo: e.proceedsTo } : {}),
        }
  return {
    property,
    storedIndex: i,
    ledger,
    ...(budget ? { budget } : {}),
    overridden: keysOf(entry?.override),
    ...(entry ? { entry } : {}),
  }
}

/** The scenario's real estate with its sources: linked entries, accounts it doesn't mention, then planned ones. */
export function planRealEstateRows(
  s: Pick<PlanScenarioT, 'realEstate' | 'ledgerAccounts'> & { expensesFrom?: 'entered' | 'budget' } & Partial<
      Pick<PlanScenarioT, 'goals'>
    >,
  facts: Facts,
): PlanRealEstateRow[] {
  const ledger = new Map(propertyFacts(facts).map((p) => [p.acctId, p]))
  const out: PlanRealEstateRow[] = []
  const linked = new Set<string>()
  s.realEstate.forEach((entry, i) => {
    if (!entry.ledgerAcctId) {
      out.push({
        property: {
          ...(entry.id ? { id: entry.id } : {}),
          label: entry.label!,
          value: entry.value!,
          basis: entry.basis ?? 0,
          appreciation: entry.appreciation,
          propertyTax: entry.propertyTax ?? 0,
          otherCosts: entry.otherCosts ?? 0,
          rent: entry.rent ?? 0,
          sale: entry.sale,
          ...(entry.proceedsTo ? { proceedsTo: entry.proceedsTo } : {}),
        },
        storedIndex: i,
        overridden: [],
        entry,
      })
      return
    }
    const l = ledger.get(entry.ledgerAcctId)
    if (!l) return
    linked.add(l.acctId)
    out.push(linkedRow(entry, i, l, s, facts))
  })
  if (s.ledgerAccounts !== 'linked')
    for (const l of ledger.values()) if (!linked.has(l.acctId)) out.push(linkedRow(undefined, null, l, s, facts))
  return out
}

/** The scenario's real estate as the engine sees it. */
export function assembleRealEstate(
  s: Pick<PlanScenarioT, 'realEstate' | 'ledgerAccounts'> & { expensesFrom?: 'entered' | 'budget' } & Partial<
      Pick<PlanScenarioT, 'goals'>
    >,
  facts: Facts,
): RealEstateT[] {
  return planRealEstateRows(s, facts)
    .map((r) => r.property)
    .filter((p): p is RealEstateT => p !== null)
}

/** The other-real-estate accounts the scenario models, whose linked budget lines aren't spending. */
export function modeledProperties(
  s: Pick<PlanScenarioT, 'realEstate' | 'ledgerAccounts'> & { expensesFrom?: 'entered' | 'budget' } & Partial<
      Pick<PlanScenarioT, 'goals'>
    >,
  facts: Facts,
): Set<string> {
  return new Set(assembleRealEstate(s, facts).flatMap((p) => (p.ledgerAcctId ? [p.ledgerAcctId] : [])))
}
