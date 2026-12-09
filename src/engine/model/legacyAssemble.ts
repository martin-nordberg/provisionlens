// The plan as the engine saw it before a migration [P15.2], for `scripts/planCheck.ts` and the migration tests: the
// reference that a migrated plan, assembled, must match. Removed with the migrations in P15.13 (Q25 in
// docs/unification.md).
//
// Version 4 (before P15.2): a linked account took the ledger's balance when `balanceFrom` was 'ledger', and its
// entered `balance` otherwise. The v4 shape is the engine's (`EngineHousehold`), so only the join differs.
import { type AccountT, EngineHousehold, type ScenarioT } from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'
import { budgetPlanFor } from './assemble.ts'
import { engineAccountFor } from './fromLedger.ts'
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
export function legacyAssembleV4(raw: unknown, facts: LedgerFacts): EngineHousehold {
  const file = EngineHousehold.parse(raw)
  return {
    ...file,
    scenarios: file.scenarios.map((s) => {
      const plan = s.expensesFrom === 'budget' ? budgetPlanFor(s, facts.budget) : null
      return {
        ...s,
        accounts: v4Accounts(s, facts),
        ...(plan ? { expenses: { ...s.expenses, items: plan.items, discretionary: plan.discretionary } } : {}),
      }
    }),
  }
}
