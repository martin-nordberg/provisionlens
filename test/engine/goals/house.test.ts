import { describe, expect, test } from 'bun:test'
import { amortize, levelPayment } from '@/engine/building/loans.ts'
import { purchasePlan } from '@/engine/goals/kinds/house.ts'
import {
  breakEvenYear,
  inputsFromGoal,
  pairIds,
  rentVsBuy,
  rentVsBuyFile,
  rentVsBuySensitivity,
} from '@/engine/goals/rentVsBuy.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold } from '@/schema/model.ts'

// P9.5 [FR-GOAL-4, FR-GOAL-19, FR-GOAL-41, D: OQ-BLD-8, D: OQ-BLD-38, RPT-BLD-10]: buying a home in the plan, a second
// home, and rent vs. buy.

describe('rent vs. buy, fixed returns', () => {
  const inputs = {
    price: 400_000,
    downPct: 0.2,
    closingPct: 0.03,
    rate: 0.06,
    termYears: 30,
    pmiRate: 0.006,
    propertyTaxRate: 0.01,
    maintenanceRate: 0.01,
    insurance: 1_500,
    appreciation: 0.04,
    rent: 24_000,
    rentGrowth: 0.03,
    inflation: 0.025,
    investReturn: 0.06,
    sellingCostPct: 0.06,
    years: 15,
  }

  test('the break-even year matches a hand-built spreadsheet', () => {
    // Built independently, year by year: monthly amortization at 6% over 30 years on $320,000; owner costs = P&I +
    // 2% of the start-of-year value + insurance growing 2.5%; rent growing 3%; the difference invested at 6%; buying
    // = value × 0.94 − balance + the owner's investments.
    const sheet: Record<number, { cost: number; balance: number; buy: number; rent: number }> = {
      1: { cost: 32_522.74, balance: 316_070.36, buy: 74_969.64, rent: 106_042.74 },
      5: { cost: 34_037.33, balance: 297_773.94, buy: 159_687.55, rent: 167_229.55 },
      6: { cost: 34_453.08, balance: 292_473.45, buy: 183_286.5, rent: 183_893.82 },
      7: { cost: 34_884.83, balance: 286_846.03, buy: 207_944.31, rent: 201_155.03 },
      15: { cost: 38_995.61, balance: 227_356.3, buy: 449_798.46, rent: 364_372.93 },
    }
    const r = rentVsBuy(inputs)
    for (const [y, v] of Object.entries(sheet)) {
      const row = r.years[Number(y) - 1]!
      expect(row.ownerCost).toBeCloseTo(v.cost, 1)
      expect(row.balance).toBeCloseTo(v.balance, 1)
      expect(row.buy).toBeCloseTo(v.buy, 1)
      expect(row.rentNetWorth).toBeCloseTo(v.rent, 1)
    }
    expect(r.breakEven).toBe(7)
  })

  test('sensitivity: faster appreciation and rent growth bring break-even sooner; higher returns push it out', () => {
    const s = rentVsBuySensitivity(inputs)
    const at = (f: string, c: number) => s.find((x) => x.factor === f && Math.sign(x.change) === c)!.breakEven!
    expect(at('appreciation', 1)).toBeLessThan(7)
    expect(at('appreciation', -1)).toBeGreaterThan(7)
    expect(at('rentGrowth', 1)).toBeLessThanOrEqual(7)
    expect(at('investReturn', 1)).toBeGreaterThan(7)
  })

  test('PMI is paid while the balance is above 78% of the price', () => {
    const low = rentVsBuy({ ...inputs, downPct: 0.1 })
    const loan = 360_000
    expect(low.years[0]!.ownerCost).toBeGreaterThan(
      rentVsBuy({ ...inputs, downPct: 0.1, pmiRate: 0 }).years[0]!.ownerCost,
    )
    expect(
      low.years[0]!.ownerCost - rentVsBuy({ ...inputs, downPct: 0.1, pmiRate: 0 }).years[0]!.ownerCost,
    ).toBeCloseTo(0.006 * loan, 6)
  })

  test('break-even from two series', () => {
    const buy = [2030, 2031, 2032].map((year, i) => ({ year, value: 100 + 20 * i }))
    const rent = [2030, 2031, 2032].map((year) => ({ year, value: 115 }))
    expect(breakEvenYear(buy, rent, 2030)).toBe(2031)
    expect(breakEvenYear(buy, rent, 2032)).toBe(2032)
  })
})

const renter = EngineHousehold.parse({
  schemaVersion: 4,
  household: {
    baseDate: '2027-01',
    state: 'TX',
    people: { person1: { birthDate: '1992-06-10', sex: 'female', ss: { status: 'not_claiming' } } },
  },
  scenarios: [
    {
      id: 'base',
      name: 'Base',
      work: { person1: { salary: 130_000, realGrowth: 0, retireAt: '2058-06' } },
      accounts: [
        { id: 'cash', type: 'cash', balance: 20_000 },
        { id: 'house', label: 'House fund', type: 'taxable', balance: 60_000, return: { mean: 0.05, sd: 0 } },
        { id: 'brokerage', type: 'taxable', balance: 20_000, return: { mean: 0.05, sd: 0 } },
      ],
      expenses: {
        items: [
          { label: 'Rent', annual: 24_000, start: '2027-01' },
          { label: 'Living', annual: 40_000, start: '2027-01' },
        ],
      },
      goals: [
        {
          id: 'home',
          kind: 'house',
          name: 'First home',
          amount: 350_000,
          date: '2029-04',
          funding: ['house'],
          house: { downPct: 0.1, rentLine: 'Rent', appreciation: { mean: 0.03, sd: 0 } },
        },
      ],
      assumptions: { inflation: { mean: 0.025 }, returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } },
    },
  ],
})

describe('a house purchase in the plan [FR-GOAL-4]', () => {
  const prep = prepare(renter)
  const rows = runDeterministic(prep, prep.people[0].age.fraMonth).rows!
  const at = (y: number) => rows.find((r) => r.year === y)!
  const plan = purchasePlan(renter.scenarios[0]!.goals[0]!, renter.scenarios[0]!, prep.baseYM)!

  test('the price grows with home prices; 10% down leaves a 90% loan at a level payment', () => {
    expect(plan.price).toBeCloseTo(350_000 * 1.03 ** 2, 6)
    expect(plan.loan).toBeCloseTo(plan.price * 0.9, 6)
    expect(plan.payment).toBeCloseTo(levelPayment(plan.loan, 0.065, 360), 9)
  })

  test('the down payment and closing costs are the goal’s need, paid from its fund', () => {
    const g = at(2029).goals![0]!
    expect(g.need).toBeCloseTo(plan.price * 0.13, 4)
    expect(g.paid).toBeCloseTo(g.need, 4)
  })

  test('at purchase the home and its mortgage begin, the rent stops and carrying costs start (with PMI)', () => {
    expect(at(2028).homeEquity).toBe(0)
    expect(at(2029).homeEquity).toBeGreaterThan(0)
    // Bought in April: carrying costs from April, mortgage payments and PMI from May.
    const pay2029 = amortize({ balance: plan.loan, annualRate: 0.065, payment: plan.payment }, 8).reduce(
      (s, r) => s + r.interest + r.principal,
      0,
    )
    const carrying2029 = (350_000 * 0.016 + 1_800) * at(2029).price * (9 / 12)
    const pmi2029 = ((0.006 * plan.loan) / 12) * 8
    expect(at(2029).housing).toBeCloseTo(pay2029 + carrying2029 + pmi2029, 2)
    // Rent only through March: the rest of the spending falls by at least $15,000.
    expect(at(2029).expenses - at(2029).housing!).toBeLessThan(at(2028).expenses - at(2028).housing! - 15_000)
    expect(at(2030).homeEquity!).toBeGreaterThan(at(2029).homeEquity!)
  })

  test('the generated pair: buying keeps the goal; renting drops it and keeps paying rent', () => {
    const pair = rentVsBuyFile(renter, 'base', 'home')
    const ids = pairIds('base')
    const buy = prepare(pair, ids.buy)
    const rent = prepare(pair, ids.rent)
    expect(buy.goals).toHaveLength(1)
    expect(rent.goals).toHaveLength(0)
    const rr = runDeterministic(rent, rent.people[0].age.fraMonth).rows!
    expect(rr.every((r) => (r.homeEquity ?? 0) === 0)).toBe(true)
    expect(inputsFromGoal(renter.scenarios[0]!, 'home')!.rent).toBe(24_000)
  })
})

describe('a second home [FR-GOAL-19]', () => {
  test('keeps the rent line and is sold at its sale date', () => {
    const f = EngineHousehold.parse({
      ...renter,
      scenarios: [
        {
          ...renter.scenarios[0]!,
          goals: [
            {
              id: 'cabin',
              kind: 'second-home',
              name: 'Cabin',
              amount: 200_000,
              date: '2030-06',
              funding: ['house'],
              house: { downPct: 0.25, sellAt: '2040-06', rentLine: 'Rent' },
            },
          ],
        },
      ],
    })
    const p = prepare(f)
    const rows = runDeterministic(p, p.people[0].age.fraMonth).rows!
    const y = (n: number) => rows.find((r) => r.year === n)!
    expect(y(2031).homeEquity).toBeGreaterThan(0)
    expect(y(2041).homeEquity).toBe(0)
    // The rent continues.
    expect(y(2031).expenses - y(2031).housing!).toBeGreaterThan(24_000 * y(2031).price)
  })
})
