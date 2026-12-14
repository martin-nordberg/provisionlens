import { describe, expect, test } from 'bun:test'
import { assembleDebts } from '@/engine/model/debtsFromLedger.ts'
import { scenarioAccountsFromLedger } from '@/engine/model/fromLedger.ts'
import { assembleIncome } from '@/engine/model/incomeFromLedger.ts'
import { leaveOutUnlisted } from '@/engine/model/leaveOutUnlisted.ts'
import type { LedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { assembleRealEstate } from '@/engine/model/realEstateFromLedger.ts'
import { PlanScenario } from '@/schema/model.ts'

// P19.2 [FR-LED-5]: the upgrade to schema 13. A scenario that took only the ledger accounts it listed gets every
// other account the plan would now take, of each kind, marked left out, so its results don't change.

const acct = (id: string, acctType: string, role: string, roleAttrs: object = {}, cents = 0) => ({
  account: { id, name: id, acctType, role, roleAttrs },
  cents,
})

const ledger = [
  acct('Roth', 'ASSET', 'roth-ira', { owner: 'person1' }, 5_000_000),
  acct('Car loan', 'LIABILITY', 'auto-loan', { rate: 0.07, payment: 45_000 }, 1_800_000),
  acct('Cabin', 'ASSET', 'other-real-estate', {}, 20_000_000),
  acct('State pension', 'INCOME', 'pension', { owner: 'person2', monthly: 250_000, startDate: '2031-07-01' }),
  acct('Consulting', 'INCOME', 'other-taxable-income', { owner: 'person1', annual: 1_000_000 }),
  acct('Royalties', 'INCOME', 'other-taxable-income', { owner: 'person1' }),
]

const facts: LedgerFacts = {
  asOf: '2026-12-31',
  accounts: ledger.map((a) => a.account) as never,
  balances: new Map(ledger.map((a) => [a.account.id, a.cents])),
  lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
  budget: null,
} as LedgerFacts

describe('the upgrade to schema 13 [P19.2]', () => {
  test('every kind the scenario didn’t list is left out, so nothing new is in the plan', () => {
    const s = PlanScenario.parse({ id: 's', name: 'Base' })
    expect(leaveOutUnlisted(s, facts)).toEqual([
      'Roth',
      'Car loan',
      'Cabin',
      'State pension',
      'Consulting',
      'Royalties',
    ])
    expect(scenarioAccountsFromLedger(s, facts)).toEqual([])
    expect(assembleDebts(s, facts).debts).toEqual([])
    expect(assembleRealEstate(s, facts)).toEqual([])
    const income = assembleIncome(s, facts)
    expect(income.annuities).toEqual([])
    expect(income.streams).toEqual([])
    // A stream without its yearly amount yet is left out too, so entering one later doesn't bring it in.
    expect(s.income.streams.map((e) => e.ledgerAcctId)).toEqual(['Consulting', 'Royalties'])
    // Each entry is valid as the schema stores it.
    expect(PlanScenario.safeParse(s).success).toBe(true)
  })

  test('what the scenario lists stays as it is', () => {
    const s = PlanScenario.parse({
      id: 's',
      name: 'Base',
      accounts: [{ type: 'roth_ira', owner: 'person1', ledgerAcctId: 'Roth', fee: 0.002 }],
      debts: [{ ledgerAcctId: 'Car loan' }],
    })
    expect(leaveOutUnlisted(s, facts)).toEqual(['Cabin', 'State pension', 'Consulting', 'Royalties'])
    expect(scenarioAccountsFromLedger(s, facts)).toMatchObject([{ type: 'roth_ira', fee: 0.002, balance: 50_000 }])
    expect(assembleDebts(s, facts).debts).toHaveLength(1)
  })
})
