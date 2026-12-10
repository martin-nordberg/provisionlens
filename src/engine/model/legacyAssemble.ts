// The plan as the engine saw it before a migration [P15.2], for `scripts/planCheck.ts` and the migration tests: the
// reference that a migrated plan, assembled, must match. Removed with the migrations in P15.13 (Q25 in
// docs/unification.md).
//
// Version 4 (before P15.2): a linked account took the ledger's balance when `balanceFrom` was 'ledger', and its
// entered `balance` otherwise. The v4 shape is the engine's (`EngineHousehold`), so only the join differs.
// Version 5 (P15.2, before P15.3): accounts as now (`override.balance`); debts and the home's mortgage held their own
// facts, in the engine's shape.
// Version 6 (P15.3, before P15.4): accounts and debts as now; the home held its own value, basis and costs (a planned
// home today), and with a home the budget's home-role lines were all left out of spending.
// Versions 6–10 (before P15.10): spending was entered (the default) or from the budget (`expensesFrom`), with the
// entered lists; with entered spending the home's and other real estate's costs were entered too.
import { z } from 'zod'
import {
  type AccountT,
  EngineHousehold,
  Household,
  PlanAccount,
  PlanScenarioBase,
  type PlanScenarioT,
  Scenario,
  type ScenarioT,
} from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'
import { assembleScenario, budgetPlanFor, type LegacyExpenses } from './assemble.ts'
import { engineAccountFor, scenarioAccountsFromLedger } from './fromLedger.ts'
import type { LedgerFacts } from './ledgerFacts.ts'

/**
 * A stored scenario before schema 11: today's, with spending entered or from the budget (`expensesFrom`) and the
 * entered lists, one-time items still allowed (before P15.8).
 */
const LegacyScenario = PlanScenarioBase.extend({
  expensesFrom: z.enum(['entered', 'budget']).optional(),
  expenses: Scenario.shape.expenses,
})

/** A stored plan of an older version read as today's, with its spending as it was. */
function legacyDocument(raw: unknown) {
  return z.object({ household: Household, scenarios: z.array(LegacyScenario).min(1) }).parse(raw)
}

type LegacyScenarioT = z.output<typeof LegacyScenario>

/** A legacy scenario's spending as it was: entered (the default) or from the budget. */
const oldSpending = (s: LegacyScenarioT): LegacyExpenses => ({
  from: s.expensesFrom ?? 'entered',
  items: s.expenses.items,
  discretionary: s.expenses.discretionary,
})

/** Today's assembly of a legacy scenario, with its spending as it was. */
function assembleLegacy(
  s: LegacyScenarioT,
  facts: LedgerFacts,
  flags: { homeCostsFromBudget?: false; incomeFromLedger?: false; workFromLedger?: false } = {},
): ScenarioT {
  const { expensesFrom: _, ...plan } = s
  return assembleScenario(plan as unknown as PlanScenarioT, facts, { ...flags, expenses: oldSpending(s) })
}

function v4Accounts(s: ScenarioT, facts: LedgerFacts): AccountT[] {
  const byId = new Map(facts.accounts.map((a) => [a.id as string, a]))
  const dollars = (id: string) => centsToDollars(Math.max(0, facts.balances.get(id) ?? 0))
  const out: AccountT[] = []
  const linked = new Set<string>()
  for (const entry of s.accounts) {
    if (!entry.ledgerAcctId) {
      out.push(entry)
      continue
    }
    if (!byId.has(entry.ledgerAcctId)) continue
    linked.add(entry.ledgerAcctId)
    out.push(entry.balanceFrom === 'ledger' ? ({ ...entry, balance: dollars(entry.ledgerAcctId) } as AccountT) : entry)
  }
  for (const a of facts.accounts) {
    if (linked.has(a.id) || s.ledgerAccounts === 'linked') continue
    const derived = engineAccountFor(a, dollars(a.id))
    if (derived) out.push({ return: { preset: 'moderate' }, fee: 0, ...derived } as AccountT)
  }
  return out
}

/** A stored plan at schema version 4, as the engine ran it then. */
/**
 * `debtsFromLoans` leaves the budget's loan interest out of spending as schema 6 does (P15.3), for tests that isolate
 * a migration from that change; planCheck leaves it off, so the "before" is the plan as the engine really ran it.
 */
export function legacyAssembleV4(raw: unknown, facts: LedgerFacts, debtsFromLoans = false): EngineHousehold {
  const file = EngineHousehold.parse(raw)
  return {
    ...file,
    scenarios: file.scenarios.map((s) => {
      const plan =
        s.expensesFrom === 'budget' && facts.budget
          ? budgetPlanFor({ assumptions: s.assumptions, home: s.home }, facts.budget, debtsFromLoans, false)
          : null
      return {
        ...s,
        accounts: v4Accounts(s, facts),
        ...(plan ? { expenses: { ...s.expenses, items: plan.items, discretionary: plan.discretionary } } : {}),
      }
    }),
  }
}

/** A stored plan at schema version 5, as the engine ran it then (`debtsFromLoans` as for v4). */
export function legacyAssembleV5(raw: unknown, facts: LedgerFacts, debtsFromLoans = false): EngineHousehold {
  const r = raw as { scenarios: { accounts?: unknown }[] }
  // The engine's schema reads everything but the accounts, which were already in the plan's shape.
  const file = EngineHousehold.parse({
    ...r,
    schemaVersion: 4,
    scenarios: r.scenarios.map((s) => ({ ...s, accounts: [] })),
  })
  return {
    ...file,
    scenarios: file.scenarios.map((s, i) => {
      const stored = z.array(PlanAccount).parse(r.scenarios[i]!.accounts ?? [])
      const plan =
        s.expensesFrom === 'budget' && facts.budget
          ? budgetPlanFor({ assumptions: s.assumptions, home: s.home }, facts.budget, debtsFromLoans, false)
          : null
      return {
        ...s,
        accounts: scenarioAccountsFromLedger({ accounts: stored, ledgerAccounts: s.ledgerAccounts }, facts),
        ...(plan ? { expenses: { ...s.expenses, items: plan.items, discretionary: plan.discretionary } } : {}),
      }
    }),
  }
}

/** A stored plan at schema version 6, as the engine ran it then. */
export function legacyAssembleV6(raw: unknown, facts: LedgerFacts): EngineHousehold {
  // A v6 home is a planned home today: no link, its own value, basis and costs.
  const doc = legacyDocument(raw)
  return {
    schemaVersion: 4,
    household: doc.household,
    scenarios: doc.scenarios.map((s) =>
      assembleLegacy(s, facts, { homeCostsFromBudget: false, incomeFromLedger: false, workFromLedger: false }),
    ),
  }
}

/** A stored plan at schema version 7, as the engine ran it then: its income the plan's own, with no accounts. */
export function legacyAssembleV7(raw: unknown, facts: LedgerFacts): EngineHousehold {
  // A v7 annuity or stream has all its facts, so it reads as a planned one today.
  const doc = legacyDocument(raw)
  return {
    schemaVersion: 4,
    household: doc.household,
    scenarios: doc.scenarios.map((s) => assembleLegacy(s, facts, { incomeFromLedger: false, workFromLedger: false })),
  }
}

/** A stored plan at schema version 8, as the engine ran it then: pay and saving the plan's own, with no paychecks. */
export function legacyAssembleV8(raw: unknown, facts: LedgerFacts): EngineHousehold {
  // A v8 salary and saving have all their facts, so they read as entered ones today.
  const doc = legacyDocument(raw)
  return {
    schemaVersion: 4,
    household: doc.household,
    scenarios: doc.scenarios.map((s) => assembleLegacy(s, facts, { workFromLedger: false })),
  }
}

/**
 * A stored plan at schema version 9 (P15.7, before P15.8), as the engine ran it then: one-time costs were expense
 * items, and no goal saved from the budget or owned an earmark, so it reads as today's plan with those items allowed.
 */
export function legacyAssembleV9(raw: unknown, facts: LedgerFacts): EngineHousehold {
  const doc = legacyDocument(raw)
  return {
    schemaVersion: 4,
    household: doc.household,
    scenarios: doc.scenarios.map((s) => assembleLegacy(s, facts)),
  }
}

/**
 * A stored plan at schema version 10 (P15.9, before P15.10), as the engine ran it then: spending entered or from the
 * budget, and with entered spending the home's and other real estate's costs entered too. A v9 plan reads the same
 * way, so this is `legacyAssembleV9`.
 */
export const legacyAssembleV10 = legacyAssembleV9
