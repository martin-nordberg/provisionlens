// The upgrade to schema 13 [P19.2, FR-LED-5]: a scenario no longer keeps a fixed list of ledger accounts. One that
// took only the accounts it listed (schema 12's `ledgerAccounts: 'linked'`, set for plans converted from ssmodel)
// gets an entry leaving out every other ledger account the plan would now take, of every kind, so its results are
// the same until the user includes them. Pure: the plan document and the ledger's facts in, the names left out back.

import { type PlanAccountT, PlanRealEstate, type PlanScenarioT, PlanWorkContribution } from '../../schema/model.ts'
import { planDebtRows } from './debtsFromLedger.ts'
import { planAccountRows } from './fromLedger.ts'
import { planAnnuityRows, streamFacts } from './incomeFromLedger.ts'
import type { LedgerFacts } from './ledgerFacts.ts'
import { payFacts, planWorkView } from './payFromLedger.ts'
import { planRealEstateRows } from './realEstateFromLedger.ts'

/** Leaves out of `s` (in place) each ledger account it doesn't list; returns their names, in the ledger's order. */
export function leaveOutUnlisted(s: PlanScenarioT, facts: LedgerFacts): string[] {
  const leftOut = new Set<string>()

  for (const r of planAccountRows(s, facts)) {
    if (r.storedIndex !== null || !r.ledger) continue
    const { balance: _, ...rest } = r.account
    // A deferred annuity's basis is the ledger's, never stored without an override.
    if (rest.type === 'deferred_annuity') delete (rest as { basis?: number }).basis
    s.accounts.push({ ...rest, ledgerAcctId: r.ledger.acctId, included: false } as PlanAccountT)
    leftOut.add(r.ledger.acctId)
  }

  for (const r of planDebtRows(s, facts)) {
    if (r.storedIndex !== null || !r.ledger) continue
    s.debts.push({ ledgerAcctId: r.ledger.acctId, included: false, refinances: [] })
    leftOut.add(r.ledger.acctId)
  }

  for (const r of planRealEstateRows(s, facts)) {
    if (r.storedIndex !== null || !r.ledger) continue
    s.realEstate.push(PlanRealEstate.parse({ ledgerAcctId: r.ledger.acctId, included: false }))
    leftOut.add(r.ledger.acctId)
  }

  for (const r of planAnnuityRows(s, facts)) {
    if (r.storedIndex !== null || !r.ledger) continue
    s.income.annuities.push({ ledgerAcctId: r.ledger.acctId, included: false })
    leftOut.add(r.ledger.acctId)
  }

  // Every income stream account, with a yearly amount or not yet: one entered later would join otherwise.
  const streamsListed = new Set(s.income.streams.flatMap((e) => (e.ledgerAcctId ? [e.ledgerAcctId] : [])))
  for (const a of facts.accounts) {
    const f = streamFacts(a, facts)
    if (!f || streamsListed.has(f.acctId)) continue
    s.income.streams.push({ ledgerAcctId: f.acctId, included: false })
    leftOut.add(f.acctId)
  }

  const pays = payFacts(facts)
  for (const person of ['person1', 'person2'] as const) {
    for (const r of planWorkView(s, pays, person).contributions) {
      if (r.storedIndex !== null || !r.ledger) continue
      s.work[person].contributions.push(PlanWorkContribution.parse({ ledgerAcctId: r.ledger.acctId, included: false }))
      leftOut.add(r.ledger.acctId)
    }
  }

  return facts.accounts.flatMap((a) => (leftOut.has(a.id as string) ? [(a.name as string) ?? (a.id as string)] : []))
}
