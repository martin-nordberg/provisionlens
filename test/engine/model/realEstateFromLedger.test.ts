import { describe, expect, test } from 'bun:test'
import { assemblePlan } from '@/engine/model/assemble.ts'
import { budgetHomeCosts } from '@/engine/model/homeFromLedger.ts'
import { loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { planRealEstateRows } from '@/engine/model/realEstateFromLedger.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { type PlanDocument, PlanRealEstate } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.5 [FR-ROLE-4, FR-ROLE-5, FR-BUD-23]: other real estate from its account, with its costs and rent from the budget
// lines linked to it, and in the Results year table's "Home + real estate".

const TODAY = '2026-11-15'
const def = SAMPLES.find((s) => s.id === 'S5')!
const built = buildSample(def, TODAY)
const facts = await (async () => {
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  await new LedgerSession(f.store, f.origId, () => {}).commandBatch(built.commands as never)
  return loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
})()
const rental = def.rental!
const rentalId = built.accounts.get('rental')!
const grown = (monthly: number) => Math.round(monthly * 12 * 1.03 * 100) / 100

describe('S5’s rental condo', () => {
  test('value and basis from its account; rent, tax and insurance from the budget lines linked to it', () => {
    const s = built.plan.scenarios[0]!
    const [row] = planRealEstateRows(s, facts)
    expect(row!.ledger).toMatchObject({ name: 'Rental condo', basis: rental.basis })
    expect(row!.ledger!.value).toBe(facts.balances.get(rentalId)! / 100)
    expect(row!.property).toMatchObject({
      label: 'Rental condo',
      value: row!.ledger!.value,
      basis: rental.basis,
      rent: grown(rental.rent),
      propertyTax: grown(rental.propertyTax),
      otherCosts: grown(rental.insurance),
    })
  })

  test('its linked lines are its own: not spending, and not the home’s costs', () => {
    const file = assemblePlan(built.plan, facts)
    const items = file.scenarios[0]!.expenses.items
    expect(items.some((i) => i.label.startsWith('Rental condo'))).toBe(false)
    const home = budgetHomeCosts(built.plan.scenarios[0]!, facts.budget)!
    const homeTax = def.spending.find((x) => x.role === 'property-tax')!.monthly
    expect(home.propertyTax).toBe(grown(homeTax))
  })

  test('it’s in the year table’s “Home + real estate”, and its rent less costs in the year’s income', () => {
    const left: PlanDocument = structuredClone(built.plan)
    left.scenarios[0]!.realEstate = [PlanRealEstate.parse({ ledgerAcctId: rentalId, included: false })]
    const rows = (doc: PlanDocument) => {
      const file = assemblePlan(doc, facts)
      const prep = prepare(file, file.scenarios[0]!.id)
      return runDeterministic(prep, fraKey(prep)).rows ?? []
    }
    const withIt = rows(built.plan)[0]!
    const without = rows(left)[0]!
    const value = facts.balances.get(rentalId)! / 100
    // Equity before the mortgage: the rent's surplus pays the home's mortgage down faster too.
    const gross = (r: typeof withIt) => (r.homeEquity ?? 0) + (r.mortgageBalance ?? 0)
    expect(gross(withIt) - gross(without)).toBeCloseTo(value * 1.03 * 0.93, 0)
    // The rent less its costs is taxable income (IRS Pub. 527).
    const net = grown(rental.rent) - grown(rental.propertyTax) - grown(rental.insurance)
    expect(withIt.agi - without.agi).toBeGreaterThanOrEqual(net - 0.01)
  }, 30_000)
})

// A planned property (no account yet) is modeled from its own facts, with zero for those not given, beside the
// linked ones [test coverage review 2026-12-16, T5].
test('a planned property: its own facts and the defaults, beside the linked rental', () => {
  const planned = PlanRealEstate.parse({
    id: 'cabin',
    label: 'Lake cabin',
    value: 250_000,
    rent: 6_000,
    proceedsTo: 'taxable',
  })
  const rows = planRealEstateRows({ realEstate: [planned] }, facts)
  expect(rows[0]).toMatchObject({
    property: {
      id: 'cabin',
      label: 'Lake cabin',
      value: 250_000,
      basis: 0,
      propertyTax: 0,
      otherCosts: 0,
      rent: 6_000,
      appreciation: { mean: 0.03, sd: 0.06 },
      sale: { mode: 'none', liquidFloor: 0, sellingCostPct: 0.07, replacementCost: 0 },
      proceedsTo: 'taxable',
    },
    storedIndex: 0,
    overridden: [],
  })
  // The sample's rental, not in the scenario's list, still joins from its account.
  expect(rows.slice(1).map((r) => r.property?.ledgerAcctId)).toContain(rentalId)
})
