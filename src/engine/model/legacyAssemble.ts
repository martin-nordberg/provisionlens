// The plan as the engine saw it before a migration [P15.2], for `scripts/planCheck.ts` and the migration tests: the
// reference that a migrated plan, assembled, must match. Removed with the migrations in P15.13 (Q25 in
// docs/unification.md).
//
// Version 4 (before P15.2): a linked account took the ledger's balance when `balanceFrom` was 'ledger', and its
// entered `balance` otherwise. The v4 shape is the engine's (`EngineHousehold`), so only the join differs.
// Version 5 (P15.2, before P15.3): accounts as now (`override.balance`); debts and the home's mortgage held their own
// facts, in the engine's shape.
import { z } from 'zod'
import { type AccountT, EngineHousehold, PlanAccount, type ScenarioT } from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'
import { budgetPlanFor } from './assemble.ts'
import { engineAccountFor, scenarioAccountsFromLedger } from './fromLedger.ts'
import type { LedgerFacts } from './ledgerFacts.ts'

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
      const plan = s.expensesFrom === 'budget' ? budgetPlanFor(s, facts.budget, debtsFromLoans) : null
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
      const plan = s.expensesFrom === 'budget' ? budgetPlanFor(s, facts.budget, debtsFromLoans) : null
      return {
        ...s,
        accounts: scenarioAccountsFromLedger({ accounts: stored, ledgerAccounts: s.ledgerAccounts }, facts),
        ...(plan ? { expenses: { ...s.expenses, items: plan.items, discretionary: plan.discretionary } } : {}),
      }
    }),
  }
}
