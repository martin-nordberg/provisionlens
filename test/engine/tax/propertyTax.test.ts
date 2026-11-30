import { describe, expect, test } from 'bun:test'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { itemizedDeduction, NO_ITEMIZED } from '@/engine/tax/itemized.ts'
import { personalPropertyTax } from '@/engine/tax/property.ts'
import { stateModel } from '@/engine/tax/state/index.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// FR-TAX-13, D: OQ-TAX-5, D: OQ-TAX-6: property taxes from the bill, indexed, and their place under the SALT cap.
// Sources: S.C. Code 12-37-2610 (SC counties tax vehicles); IRC 164(b)(6)-(7) as amended by P.L. 119-21 (SALT cap
// $40,400 for 2026, reduced by 30% of MAGI over $505,000, not below $10,000).

const ctx = { baseYear: 2027, price: 1.1, medical: 1.2 }
const car = { label: 'Car', annual: 600, start: '2027-01', indexing: 'inflation' as const }

describe('personal property tax', () => {
  test('indexed from the bill, prorated by month', () => {
    expect(personalPropertyTax([car], 2030, ctx, true)).toBeCloseTo(660, 6)
    expect(personalPropertyTax([{ ...car, end: '2030-06' }], 2030, ctx, true)).toBeCloseTo(330, 6)
    expect(personalPropertyTax([{ ...car, indexing: 0.02 }], 2029, ctx, true)).toBeCloseTo(600 * 1.02 ** 2, 6)
    expect(personalPropertyTax([{ ...car, indexing: 'none' }], 2035, ctx, true)).toBe(600)
  })

  test('only where the state levies it', () => {
    expect(stateModel('SC').leviesPersonalProperty).toBe(true)
    expect(stateModel('FL').leviesPersonalProperty).toBe(false)
    expect(personalPropertyTax([car], 2030, ctx, false)).toBe(0)
  })
})

describe('the SALT cap', () => {
  test('state income tax and both property taxes share the cap', () => {
    const it = { ...NO_ITEMIZED, propertyTax: 8000 + 2000 }
    // 35,000 + 10,000 = 45,000, capped at 40,400.
    expect(itemizedDeduction(2026, 300000, 300000, 35000, it, 640600, 0).salt).toBe(40400)
    // MAGI 600,000: 40,400 − 30% × 95,000 = 11,900.
    expect(itemizedDeduction(2026, 600000, 600000, 35000, it, 640600, 0).salt).toBeCloseTo(11900, 6)
    // Under the cap, all of it counts.
    expect(itemizedDeduction(2026, 150000, 150000, 6000, it, 640600, 0).salt).toBe(16000)
  })
})

describe('in the plan', () => {
  test('a vehicle tax is paid and itemized in SC, and stops after a move to Florida', async () => {
    const base = await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text()
    const load = (text: string) => {
      const r = parseHouseholdYaml(text)
      if (!r.ok) throw new Error(JSON.stringify(r.errors))
      return prepare(r.value)
    }
    const withCar = base
      .replace('  state: SC\n', '  state: SC\n  moves: [{ date: 2030-06, state: FL }]\n')
      .replace(
        '    strategy:',
        '    personalPropertyTaxes:\n      - { label: Car, annual: 600, start: 2027-01 }\n    strategy:',
      )
    const noCar = base.replace('  state: SC\n', '  state: SC\n  moves: [{ date: 2030-06, state: FL }]\n')
    const a = load(withCar)
    const b = load(noCar)
    const ra = runDeterministic(a, a.people[0].age.fraMonth).rows!
    const rb = runDeterministic(b, b.people[0].age.fraMonth).rows!
    const diff = (y: number) => ra.find((r) => r.year === y)!.expenses - rb.find((r) => r.year === y)!.expenses
    expect(diff(2027)).toBeCloseTo(600, 6) // base year: no inflation yet
    expect(diff(2030)).toBeCloseTo(600 * 1.025 ** 3, 6)
    expect(diff(2031)).toBe(0) // Florida from January 2031
  })
})
