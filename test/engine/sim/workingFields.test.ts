import { describe, expect, test } from 'bun:test'
import { netSpending, readinessByYear, retirementNeed } from '@/engine/goals/independence.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold } from '@/schema/model.ts'

// P13.4 [FR-BLD-5, D: OQ-UI-16]: the fields Building Years › Results needs that the year rows didn't carry: wages per
// adult, self-employment profit and tax, interest paid, the tax traditional saving saved, and retirement readiness.

const worker = (extra: Record<string, unknown> = {}) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: { person1: { name: 'Ana', birthDate: '1990-06-01', sex: 'female', ss: { status: 'not_claiming' } } },
    },
    scenarios: [
      {
        id: 'a',
        name: 'A',
        work: {
          person1: {
            salary: 90_000,
            realGrowth: 0,
            retireAt: '2055-06',
            contributions: [{ account: 'k401', percent: 0.1 }],
          },
        },
        accounts: [
          { id: 'k401', type: 'traditional_401k', owner: 'person1', balance: 50_000, currentEmployer: true },
          { type: 'cash', balance: 20_000 },
          { type: 'taxable', balance: 0 },
        ],
        expenses: { items: [{ label: 'Living', annual: 40_000, start: '2027-01' }] },
        assumptions: { mortality: { mode: 'fixed' }, inflation: { mean: 0 } },
        ...extra,
      },
    ],
  })

const firstYear = (file: EngineHousehold) => {
  const prep = prepare(file)
  return runDeterministic(prep, prep.people[0].age.fraMonth).rows![0]!
}

/** Interest over the first 12 payments of a loan, amortized monthly. */
function yearInterest(balance: number, rate: number, payment: number): number {
  let b = balance
  let paid = 0
  for (let k = 0; k < 12; k++) {
    const i = b * (rate / 12)
    paid += i
    b -= payment - i
  }
  return paid
}

describe('wages and self-employment', () => {
  test('wages per adult add up to the earnings', () => {
    const y = firstYear(worker())
    expect(y.wages).toEqual([90_000, 0])
    expect(y.seProfit).toEqual([0, 0])
    expect(y.seTax).toBe(0)
  })

  test('self-employment tax: 15.3% of 92.35% of net profit under the wage base (IRC 1401, 1402)', () => {
    // https://www.irs.gov/businesses/small-businesses-self-employed/self-employment-tax-social-security-and-medicare-taxes
    const f = worker({
      work: { person1: { retireAt: '2055-06', businesses: [{ label: 'Studio', netProfit: 100_000, realGrowth: 0 }] } },
    })
    const y = firstYear(f)
    expect(y.seProfit![0]).toBeCloseTo(100_000, 6)
    expect(y.seTax).toBeCloseTo(100_000 * 0.9235 * 0.153, 4)
    expect(y.seTax).toBeCloseTo(y.payrollTax, 4)
  })
})

describe('interest paid', () => {
  test('mortgage and loan interest, amortized monthly', () => {
    const y = firstYear(
      worker({
        home: { value: 400_000, mortgage: { balance: 300_000, asOf: '2026-12', rate: 0.06, payment: 1_798.65 } },
        debts: [{ label: 'Car', kind: 'auto', balance: 20_000, asOf: '2026-12', rate: 0.04, payment: 500 }],
      }),
    )
    expect(y.mortgageInterest).toBeCloseTo(yearInterest(300_000, 0.06, 1_798.65), 0)
    expect(y.debtInterest).toBeCloseTo(yearInterest(20_000, 0.04, 500), 0)
  })
})

describe('tax saved by traditional saving', () => {
  test('a year inside the 22% bracket saves 22% of what was saved before tax (IRC 1(j), 402(g))', () => {
    // With and without the deferrals, taxable income stays in the 22% bracket (Rev. Proc. 2025-32 brackets, carried
    // forward), and 401(k) deferrals are still FICA wages, so payroll tax doesn't change.
    const y = firstYear(worker())
    expect(y.preTaxSaving).toBeGreaterThanOrEqual(9_000 - 0.01)
    expect(y.preTaxSaving).toBeLessThan(20_000)
    expect(y.taxSavedByPreTax).toBeCloseTo(0.22 * y.preTaxSaving!, 0)
  })

  test('no traditional saving, no tax saved', () => {
    const f = worker({
      work: { person1: { salary: 90_000, realGrowth: 0, retireAt: '2055-06', contributions: [] } },
      saving: { order: ['taxable'] },
    })
    const y = firstYear(f)
    expect(y.preTaxSaving ?? 0).toBe(0)
    expect(y.taxSavedByPreTax ?? 0).toBe(0)
  })
})

describe('retirement readiness (FR-GOAL-20)', () => {
  test("liquid savings as a share of what retirement needs at the hand-off, in today's dollars", () => {
    const prep = prepare(worker())
    const rows = runDeterministic(prep, prep.people[0].age.fraMonth).rows!
    const ready = readinessByYear(prep, rows, 2055)
    const need = retirementNeed(rows, 2055, 0.04)
    expect(need).toBeGreaterThan(0)
    expect([...ready.keys()].at(0)).toBe(2027)
    expect([...ready.keys()].at(-1)).toBe(2055)
    const at = (y: number) => rows.find((r) => r.year === y)!
    // Each year's share is that year's savings over the same need.
    const ratio = ready.get(2040)! / ready.get(2030)!
    expect(ratio).toBeCloseTo(at(2040).liquid / at(2040).price / (at(2030).liquid / at(2030).price), 9)
    // Saving while working: readiness grows.
    expect(ready.get(2054)!).toBeGreaterThan(ready.get(2028)!)
    // The need counts each retired year's net spending, discounted.
    expect(retirementNeed(rows, 2100, 0.04)).toBe(0)
    expect(netSpending(at(2060))).toBeGreaterThan(0)
  })

  test('ssmodel households without a work model get none of the working-years fields', () => {
    const f = worker({ work: {} })
    const y = firstYear(f)
    expect(y.wages).toBeUndefined()
    expect(y.taxSavedByPreTax).toBeUndefined()
  })
})
