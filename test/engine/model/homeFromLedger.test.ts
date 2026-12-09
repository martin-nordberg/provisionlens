import { describe, expect, test } from 'bun:test'
import { assemblePlan, assembleScenario, budgetPlanFor } from '@/engine/model/assemble.ts'
import { planHomeView } from '@/engine/model/homeFromLedger.ts'
import { loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.4 [FR-ROLE-5, FR-LED-9, FR-BUD-23]: the home's value is its account's balance and its basis the account's cost
// basis; with spending from the budget, its costs are the budget's ongoing home lines, which end with a sale.

const TODAY = '2026-11-15'

async function sample(id: string) {
  const def = SAMPLES.find((s) => s.id === id)!
  const built = buildSample(def, TODAY)
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  await new LedgerSession(f.store, f.origId, () => {}).commandBatch(built.commands as never)
  const facts = await loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
  return { def, built, facts }
}

describe('the home from its account', () => {
  test('value from the balance, basis from the account, costs from the budget; overrides replace them', async () => {
    const { def, built, facts } = await sample('S3')
    const s = built.plan.scenarios[0]!
    const view = planHomeView(s, facts)!
    const balance = facts.balances.get(built.accounts.get('home')!)! / 100
    expect(view.ledger).toMatchObject({ name: 'Home', value: balance, basis: def.balances.home! * 0.7 })
    // Year 1's budget: this year's monthly lines grown 3%, and upkeep at 1% of the value.
    const grown = (monthly: number) => Math.round(monthly * 12 * 1.03 * 100) / 100
    expect(view.budgetCosts).toEqual({
      propertyTax: grown(95),
      insurance: grown(110),
      maintenance: Math.round(def.balances.home! * 0.01 * 1.03 * 100) / 100,
    })
    expect(view.home).toMatchObject({ value: balance, costs: view.budgetCosts })
    const over = planHomeView(
      { ...s, home: { ...s.home!, override: { value: 250_000, costs: { insurance: 2_000 } } } },
      facts,
    )!
    expect(over.home).toMatchObject({ value: 250_000, costs: { insurance: 2_000, propertyTax: grown(95) } })
    expect(over.overridden).toEqual(['value', 'costs.insurance'])
  }, 30_000)

  test('with spending entered, the entered costs; a home whose account is gone is left out', async () => {
    const { built, facts } = await sample('S3')
    const s = built.plan.scenarios[0]!
    expect(planHomeView({ ...s, expensesFrom: 'entered' }, facts)!.home!.costs).toEqual(s.home!.costs)
    const gone = { ...s, home: { ...s.home!, ledgerAcctId: 'acctgone000000000000000000' } }
    expect(assembleScenario(gone, facts).home).toBeUndefined()
  }, 30_000)

  test('a sale stops the budgeted home costs: they are the home’s, not spending', async () => {
    const { built, facts } = await sample('S3')
    const plan = structuredClone(built.plan)
    const s = plan.scenarios[0]!
    s.home!.sale = { ...s.home!.sale, mode: 'planned', date: '2030-06' }
    // The budget's home lines aren't spending items; they're the home's costs, with the reason shown on Spending.
    const items = budgetPlanFor({ assumptions: s.assumptions, home: s.home }, facts.budget)!
    const homeLines = facts.budget!.year1.lines.filter((l) =>
      ['property-tax', 'home-insurance', 'home-maintenance'].includes(facts.budget!.roles.get(l.acctId!) ?? ''),
    )
    expect(homeLines.length).toBe(3)
    for (const l of homeLines)
      expect(items.excluded.find((e) => e.lineId === l.id)?.reason).toContain('home’s costs, which end with a sale')
    const file = assemblePlan(plan, facts)
    const prep = prepare(file, s.id)
    const rows = runDeterministic(prep, fraKey(prep)).rows
    const housing = (y: number) => rows?.find((r) => r.year === y)?.housing ?? 0
    const costs = Object.values(file.scenarios[0]!.home!.costs).reduce((t, c) => t + c, 0)
    expect(housing(2028)).toBeGreaterThan(costs)
    expect(housing(2031)).toBe(0)
  }, 30_000)
})
