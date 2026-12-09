import { describe, expect, test } from 'bun:test'
import { makeMortgage, mortgagePaidInYear } from '@/engine/accounts/mortgage.ts'
import { parseYM } from '@/engine/core/dates.ts'
import { assemblePlan } from '@/engine/model/assemble.ts'
import { assembleDebts, planDebtRows } from '@/engine/model/debtsFromLedger.ts'
import { type FactAccount, type LedgerFacts, loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import type { PlanDebtT, PlanScenarioT } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.3 [FR-GOAL-5, FR-GOAL-7, FR-ROLE-5, FR-ROLE-11, FR-BUD-23]: every account in a loan role is a plan debt, its
// balance from the ledger and its rate and payment from its role; the mortgage secured by the home is the home's.

const TODAY = '2026-11-15'

async function sample(id: string) {
  const def = SAMPLES.find((s) => s.id === id)!
  const built = buildSample(def, TODAY)
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  await new LedgerSession(f.store, f.origId, () => {}).commandBatch(built.commands as never)
  const facts = await loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
  return { built, facts }
}

/** Ledger facts by hand: liability accounts with role attributes and balances in cents. */
function facts(accounts: (FactAccount & { cents: number })[]): LedgerFacts {
  return {
    asOf: '2026-12-31',
    accounts,
    balances: new Map(accounts.map((a) => [a.id as string, a.cents])),
    lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
    budget: null,
  }
}
const loan = (id: string, role: string, cents: number, roleAttrs: object = {}) =>
  ({ id, name: id, acctType: 'LIABILITY', role, roleAttrs, cents }) as FactAccount & { cents: number }
const scenario = (debts: PlanDebtT[], extra: Partial<PlanScenarioT> = {}) =>
  ({ debts, ledgerAccounts: 'all', ...extra }) as Pick<PlanScenarioT, 'debts' | 'ledgerAccounts' | 'home'>

describe('loan accounts as plan debts', () => {
  const f = facts([
    loan('car', 'auto-loan', 1_800_000, { rate: 0.07, payment: 45_000 }),
    loan('card', 'credit-card', 120_000),
    loan('carried', 'credit-card', 600_000, { rate: 0.22, payment: 18_000 }),
    loan('student', 'private-student-loan', 2_000_000, { rate: 0.05 }),
  ])

  test('a loan takes the ledger’s balance and the role’s rate and payment, as of the day before the base date', () => {
    const { debts } = assembleDebts(scenario([]), f)
    expect(debts.find((d) => d.id === 'car')).toMatchObject({
      kind: 'auto',
      ledgerAcctId: 'car',
      balance: 18_000,
      asOf: '2026-12',
      rate: 0.07,
      payment: 450,
    })
  })

  test('a card is a debt only with a rate and payment; another loan without them is flagged and left out', () => {
    const rows = planDebtRows(scenario([]), f)
    const by = (id: string) => rows.find((r) => r.ledger?.acctId === id)!
    expect(by('card')).toMatchObject({ debt: null, included: false, missing: [] })
    expect(by('carried').debt).toMatchObject({ kind: 'credit-card', rate: 0.22, payment: 180 })
    expect(by('student')).toMatchObject({ debt: null, included: true, missing: ['payment'] })
    expect(assembleDebts(scenario([]), f).debts.map((d) => d.id)).toEqual(['car', 'carried'])
  })

  test('overrides replace the ledger’s facts in this scenario; included: false leaves a loan out', () => {
    const rows = planDebtRows(
      scenario([
        { id: 'auto', ledgerAcctId: 'car', override: { rate: 0.05 }, refinances: [] },
        { ledgerAcctId: 'student', override: { payment: 230 }, refinances: [] },
        { ledgerAcctId: 'carried', included: false, refinances: [] },
      ]),
      f,
    )
    expect(rows[0]).toMatchObject({ storedIndex: 0, overridden: ['rate'] })
    expect(rows[0]!.debt).toMatchObject({ id: 'auto', label: 'car', rate: 0.05, payment: 450 })
    expect(rows[1]).toMatchObject({ missing: [], debt: { payment: 230, rate: 0.05 } })
    expect(rows[2]).toMatchObject({ debt: null, included: false })
    // The card paid in full isn't mentioned, so it joins (still left out).
    expect(rows.map((r) => r.ledger?.acctId)).toEqual(['car', 'student', 'carried', 'card'])
  })

  test('a scenario with only linked accounts ignores loans it doesn’t mention; a gone account’s entry is dropped', () => {
    const s = scenario(
      [
        { ledgerAcctId: 'car', refinances: [] },
        { ledgerAcctId: 'gone', refinances: [] },
      ],
      {
        ledgerAccounts: 'linked',
      },
    )
    expect(planDebtRows(s, f).map((r) => r.ledger?.acctId)).toEqual(['car'])
  })
})

describe('the mortgage', () => {
  const home = { value: 400_000 } as PlanScenarioT['home']
  const f = facts([
    { id: 'house', name: 'House', acctType: 'ASSET', role: 'primary-home', roleAttrs: {}, cents: 40_000_000 } as never,
    loan('rental', 'mortgage', 9_000_000, { rate: 0.06, payment: 70_000, securedBy: 'rent' }),
    loan('mtg', 'mortgage', 25_000_000, { rate: 0.04, payment: 160_000, securedBy: 'house' }),
    { id: 'rent', name: 'Rent', acctType: 'ASSET', role: 'other-real-estate', roleAttrs: {}, cents: 1 } as never,
  ])

  test('is the home’s, with the scenario’s extra principal; one on other real estate is another debt', () => {
    const { mortgage, debts } = assembleDebts(
      scenario([{ id: 'mortgage', ledgerAcctId: 'mtg', extraMonthly: 200, refinances: [] }], { home }),
      f,
    )
    expect(mortgage).toEqual({ balance: 250_000, asOf: '2026-12', rate: 0.04, payment: 1_600, extraMonthly: 200 })
    expect(debts).toEqual([expect.objectContaining({ id: 'rental', kind: 'other', balance: 90_000 })])
  })

  test('without a home in the scenario, it isn’t modeled', () => {
    const { mortgage, debts } = assembleDebts(scenario([]), f)
    expect(mortgage).toBeUndefined()
    expect(debts.map((d) => d.id)).toEqual(['rental'])
  })
})

// The budget and the plan agree on year 1's loan payments [FR-BUD-23]: both start from the same balance, rate and
// payment, so the budget's loan-payment lines (principal and interest) equal the plan's debt service in year 1.
describe.each(SAMPLES.map((s) => s.id))('sample %s', (id) => {
  test('the budget’s year-1 loan payments equal the plan’s year-1 debt service', async () => {
    const { built, facts: lf } = await sample(id)
    const year1 = lf.budget!.year1
    const loanLines = new Set(year1.lines.filter((l) => l.pattern.kind === 'loan-payment').map((l) => l.id))
    const budgeted = year1.occurrences.filter((o) => loanLines.has(o.lineId)).reduce((t, o) => t + o.amount, 0) / 100
    const file = assemblePlan(built.plan, lf)
    const s = file.scenarios[0]!
    const prep = prepare(file, s.id)
    const rows = runDeterministic(prep, fraKey(prep)).rows
    const row = rows?.find((r) => r.year === year1.year)
    if (!row) throw new Error('no year-1 row')
    const m = s.home?.mortgage
    const mortgage = m
      ? mortgagePaidInYear(makeMortgage(m.balance, m.rate, parseYM(m.asOf), m.payment), year1.year, prep.baseYM)
      : 0
    const planned = (row.debtPayments ?? 0) + mortgage
    expect(Math.abs(planned - budgeted)).toBeLessThan(1)
    if (built.plan.scenarios[0]!.debts.length > 0) expect(budgeted).toBeGreaterThan(0)
  }, 30_000)
})
