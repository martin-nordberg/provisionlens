import { describe, expect, test } from 'bun:test'
import type { YearTrace } from '@/engine/explain/trace.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { type EngineHousehold, RealEstate } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// Other real estate [P15.5, Q21]: an illiquid asset that appreciates, carries costs, earns rent taxed less its
// expenses, and can be sold with its gain taxed from its basis.

const file = await (async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  return r.value
})()

const cabin = (extra: Record<string, unknown> = {}) =>
  RealEstate.parse({
    label: 'Rental condo',
    value: 300_000,
    basis: 200_000,
    appreciation: { mean: 0.04, sd: 0.1 },
    ...extra,
  })

function run(realEstate: ReturnType<typeof RealEstate.parse>[], year: number) {
  const f: EngineHousehold = structuredClone(file)
  f.scenarios[0]!.realEstate = realEstate
  const p = prepare(f, f.scenarios[0]!.id)
  const trace: YearTrace = { year }
  const rows = runDeterministic(p, p.people[0].age.fraMonth, true, trace).rows!
  return { prep: p, row: rows.find((r) => r.year === year)!, data: trace.data!, rows }
}

describe('other real estate', () => {
  test('appreciates and counts toward equity net of selling costs', () => {
    const base = run([], 2027).row.homeEquity ?? 0
    const withIt = run([cabin()], 2027).row.homeEquity ?? 0
    // A year at the mean (the deterministic path), less 7% selling costs.
    expect(withIt - base).toBeCloseTo(300_000 * 1.04 * 0.93, 2)
  })

  test('carries its costs; unrented, its property tax is itemized like the home’s', () => {
    const base = run([], 2027).row.housing ?? 0
    const r = run([cabin({ propertyTax: 3_000, otherCosts: 2_000 })], 2027)
    expect((r.row.housing ?? 0) - base).toBeCloseTo(5_000, 6)
    // Real estate taxes on property held for personal use are deductible on Schedule A (line 5b); a rental's are a
    // rental expense instead (IRS Pub. 527, "Rental Expenses").
    expect(r.prep.properties.at(-1)!.propertyTax).toBe(3_000)
    expect(run([cabin({ propertyTax: 3_000, rent: 24_000 })], 2027).prep.properties.at(-1)!.propertyTax).toBe(0)
  })

  test('rent is ordinary income less its expenses; a loss isn’t deducted', () => {
    // IRS Pub. 527, "Rental Income" and "Rental Expenses": rent is income, and the costs of renting it are deducted
    // from it. Depreciation is left out of the plan (Q21), and so is a passive loss (Pub. 925).
    const rented = run([cabin({ propertyTax: 4_000, otherCosts: 2_000, rent: 24_000 })], 2027).data
    expect(rented.propertyIncome).toBe(24_000)
    expect(rented.rentalTaxable).toBe(18_000)
    const loss = run([cabin({ propertyTax: 4_000, otherCosts: 2_000, rent: 3_000 })], 2027).data
    expect(loss.rentalTaxable).toBe(0)
  })

  test('a sale realizes its gain from the basis, net of selling costs, and the equity ends', () => {
    // IRS Pub. 544, "Figuring Gain or Loss": gain is the amount realized (the price less selling expenses) minus the
    // adjusted basis. No exclusion: Section 121 is for a main home only (Pub. 523).
    const sold = cabin({ sale: { mode: 'planned', date: '2029-01' } })
    const r = run([sold], 2029)
    const value = 300_000 * 1.04 ** 2
    expect(r.data.saleGain).toBeCloseTo(value * 0.93 - 200_000, 2)
    expect(r.row.homeEquity ?? 0).toBeCloseTo(run([], 2029).row.homeEquity ?? 0, 6)
  })

  test('the proceeds go to a chosen account', () => {
    const f: EngineHousehold = structuredClone(file)
    f.scenarios[0]!.accounts[0]!.id = 'brokerage'
    f.scenarios[0]!.realEstate = [cabin({ proceedsTo: 'brokerage' })]
    expect(prepare(f, f.scenarios[0]!.id).properties.at(-1)!.proceedsTo).toBe(0)
  })
})
