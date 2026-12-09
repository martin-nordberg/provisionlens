import { describe, expect, test } from 'bun:test'
import { waterfallDestinations } from '@/engine/building/destinations.ts'
import { DEFAULT_WATERFALL, type Destination, runWaterfall } from '@/engine/building/waterfall.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold } from '@/schema/model.ts'

// FR-BLD-4, D: OQ-BLD-2, D: OQ-BLD-27: the surplus by the priority list, step by step, and a shortfall year.

const flat22 = (d: readonly [number, number]) => 0.22 * (d[0] + d[1])

describe('the waterfall, step by step', () => {
  const steps: Record<string, Destination[]> = {
    match: [{ target: 1, room: 2_000, deductibleFor: 0, matchRate: 1, employerTarget: 1 }],
    pledges: [], // goals arrive in P9
    'emergency-month': [{ target: 0, room: 3_000 }],
    'high-rate-debt': [{ target: 'debts', room: 5_000 }],
    'emergency-full': [{ target: 0, room: 15_000 }],
    hsa: [{ target: 2, room: 4_000, deductibleFor: 0 }],
    retirement: [{ target: 1, room: 10_000, deductibleFor: 0 }],
    'extra-mortgage': [{ target: 'mortgage', room: 50_000 }],
    taxable: [{ target: 3, room: Number.POSITIVE_INFINITY }],
  }
  test('the default order: match, emergency month, high-rate debt, the full fund, HSA, retirement…', () => {
    const r = runWaterfall({ surplus: 30_000, order: DEFAULT_WATERFALL, steps, taxSaved: flat22 })
    const got = r.allocations.map((a) => [a.step, Math.round(a.amount * 100) / 100, Math.round(a.cost * 100) / 100])
    // A deductible step costs 78% of its amount at a flat 22% rate.
    expect(got).toEqual([
      ['match', 2_000, 1_560],
      ['emergency-month', 3_000, 3_000],
      ['high-rate-debt', 5_000, 5_000],
      ['emergency-full', 15_000, 15_000],
      ['hsa', 4_000, 3_120],
      ['retirement', 2_974.36, 2_320],
    ])
    expect(r.allocations[0]!.employer).toBe(2_000)
    expect(r.leftover).toBeCloseTo(0, 6)
    expect(r.deductions[0]).toBeCloseTo(2_000 + 4_000 + 2_974.36, 1)
    expect(r.taxSaved).toBeCloseTo(0.22 * r.deductions[0], 6)
  })

  test('with more surplus, extra mortgage principal, then taxable investing', () => {
    const r = runWaterfall({ surplus: 100_000, order: DEFAULT_WATERFALL, steps, taxSaved: flat22 })
    const by = (s: string) => r.allocations.find((a) => a.step === s)!
    expect(by('retirement').amount).toBe(10_000)
    expect(by('extra-mortgage').amount).toBe(50_000)
    const spent = r.allocations.reduce((t, a) => t + a.cost, 0)
    expect(by('taxable').amount).toBeCloseTo(100_000 - (spent - by('taxable').cost), 6)
  })

  test('the household’s own order, and steps with no room pass everything on', () => {
    const r = runWaterfall({ surplus: 10_000, order: ['taxable', 'match'], steps, taxSaved: flat22 })
    expect(r.allocations.map((a) => a.step)).toEqual(['taxable'])
    const none = runWaterfall({ surplus: 10_000, order: ['pledges', 'must-have-goals'], steps, taxSaved: flat22 })
    expect(none.leftover).toBe(10_000)
  })
})

describe('the destinations of a working year', () => {
  const room = {
    plans: [
      {
        person: 0 as const,
        account: 1,
        rothAccount: 5,
        rothShare: 0.5,
        pay: 100_000,
        deferral: 2_000,
        match: [
          { rate: 1, upTo: 0.03 },
          { rate: 0.5, upTo: 0.02 },
        ],
      },
    ],
    deferral: [22_500, 0] as [number, number],
    iras: [{ person: 0 as const, account: 4, kind: 'roth' as const, room: 7_500 }],
    hsas: [{ person: 0 as const, account: 2, room: 4_400 }],
    own: [2_000, 0] as [number, number],
  }
  const d = waterfallDestinations({
    room,
    wages: [100_000, 0],
    target: 0.15,
    emergency: { account: 0, balance: 5_000, monthly: 4_000, months: 6 },
    highRateDebt: 8_000,
    mortgage: 200_000,
    taxableAccount: 3,
  })
  test('the match: defer to 5% of pay, split traditional and Roth, matched at the marginal rate', () => {
    expect(d.match!.map((x) => [x.target, x.room])).toEqual([
      [1, 1_500],
      [5, 1_500],
    ])
    expect(d.match![0]!.matchRate).toBeCloseTo(2_000 / 3_000, 9)
    expect(d.match![0]!.deductibleFor).toBe(0)
    expect(d.match![1]!.deductibleFor).toBeUndefined()
  })
  test('the emergency fund, debt, HSA, retirement to 15% of pay, the mortgage and taxable', () => {
    expect(d['emergency-month']![0]!.room).toBe(0) // $5,000 already covers a month
    expect(d['emergency-full']![0]!.room).toBe(19_000)
    expect(d['high-rate-debt']![0]!.room).toBe(8_000)
    expect(d.hsa![0]!.room).toBe(4_400)
    // 15% of $100,000 less the $2,000 deferred and the $3,000 for the match: $10,000 more, in the plan.
    expect(d.retirement!.reduce((s, x) => s + x.room, 0)).toBe(10_000)
    expect(d['extra-mortgage']![0]!.room).toBe(200_000)
    expect(d.taxable![0]!.target).toBe(3)
  })
})

describe('in the simulation', () => {
  const file = (o: object = {}) =>
    EngineHousehold.parse({
      schemaVersion: 4,
      household: {
        baseDate: '2027-01',
        people: { person1: { birthDate: '1990-06-01', sex: 'male', ss: { status: 'not_claiming' } } },
      },
      scenarios: [
        {
          id: 'a',
          name: 'A',
          work: {
            person1: {
              salary: 100_000,
              realGrowth: 0,
              retireAt: '2055-01',
              contributions: [{ account: 'k', percent: 0.02, match: [{ rate: 1, upTo: 0.04 }] }],
            },
          },
          accounts: [
            { id: 'cash', type: 'cash', balance: 2_000 },
            { id: 'k', type: 'traditional_401k', owner: 'person1', balance: 0 },
            { id: 'tax', type: 'taxable', balance: 100_000 },
          ],
          expenses: { items: [{ label: 'Living', annual: 40_000, start: '2027-01' }] },
          assumptions: { mortality: { mode: 'fixed' } },
          ...o,
        },
      ],
    })
  const run = (f: ReturnType<typeof file>) => {
    const p = prepare(f)
    return runDeterministic(p, p.people[0].age.fraMonth).rows!
  }

  test('a surplus year: the match first, the emergency fund, then saving to the target and taxable', () => {
    const y = run(file())[0]!
    // 2% from pay, then 2% more for the full match; then the target (15%) in the plan.
    expect(y.employerContributions!).toBeCloseTo(0.04 * y.earnings, 4)
    expect(y.contributions!).toBeCloseTo(0.15 * y.earnings, 4)
    // Six months of spending in the emergency fund (cash), the rest to taxable.
    expect(y.endBalances[0]!).toBeGreaterThan(18_000)
    expect(y.savingsDrawn).toBe(0)
  })

  test('a shortfall year draws cash first, then taxable, and is flagged', () => {
    const f = file({
      expenses: {
        items: [
          { label: 'Living', annual: 40_000, start: '2027-01' },
          { label: 'Medical bill', annual: 120_000, start: '2027-06', oneTime: true },
        ],
      },
    })
    const y = run(f)[0]!
    expect(y.savingsDrawn!).toBeGreaterThan(0)
    expect(y.withdrawals[0]).toBeCloseTo(2_000, 6) // all the cash
    expect(y.withdrawals[2]!).toBeGreaterThan(0) // then taxable
    expect(y.withdrawals[1]).toBe(0) // the 401(k) untouched
  })
})
