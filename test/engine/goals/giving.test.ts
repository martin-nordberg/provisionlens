import { describe, expect, test } from 'bun:test'
import { bunchingComparison } from '@/engine/goals/giving.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { candidateMetrics } from '@/engine/recommend/metrics.ts'
import { federalRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { runShard } from '@/engine/sim/monteCarlo.ts'
import { EngineHousehold, type EngineHouseholdInput } from '@/schema/model.ts'

// P9.10 [FR-GOAL-23 to FR-GOAL-26, D: OQ-BLD-27 to OQ-BLD-29]: gift bunching compares itemizing every N years with
// giving yearly through the itemized-deduction logic (FR-TAX-6); pledges, legacy targets and floors, windfall giving.

const givers = (over: Partial<EngineHouseholdInput['scenarios'][number]> = {}) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: {
        person1: { birthDate: '1975-04-10', sex: 'female', ss: { status: 'not_claiming' } },
        person2: { birthDate: '1976-09-02', sex: 'male', ss: { status: 'not_claiming' } },
      },
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        work: {
          person1: { salary: 150_000, realGrowth: 0, retireAt: '2040-04' },
          person2: { salary: 50_000, realGrowth: 0, retireAt: '2040-04' },
        },
        accounts: [
          { id: 'cash', type: 'cash', balance: 40_000 },
          { id: 'brokerage', type: 'taxable', balance: 300_000 },
        ],
        expenses: { items: [{ label: 'Living', annual: 90_000, start: '2027-01' }] },
        assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } },
        ...over,
      },
    ],
  })

const tithe = {
  id: 'give',
  kind: 'gift-bunching',
  name: 'Church',
  amount: 15_000,
  date: '2027-01',
  end: '2032-12',
  deductible: 'charity',
} as const

describe('gift bunching [FR-GOAL-26, D: OQ-BLD-29]', () => {
  const file = givers({ goals: [tithe] })
  const rows = bunchingComparison(file, 'base', 'give', [1, 3])

  test('$15,000 a year is below the standard deduction, so giving yearly never itemizes', () => {
    // 2026 standard deduction, married filing jointly (P.L. 119-21, Rev. Proc. 2025-32).
    expect(federalRules.params(2026).value.standardDeduction.mfj).toBeGreaterThan(15_000 * 2)
    expect(rows[0]!.itemizingYears).toEqual([])
    expect(rows[0]!.saved).toBe(0)
  })

  test('bunching three years’ gifts itemizes in the first year of each block and saves tax', () => {
    expect(rows[1]!.itemizingYears).toEqual([2027, 2030])
    expect(rows[1]!.saved).toBeGreaterThan(1_000)
  })

  test('only the deduction moves: spending is the same every year', () => {
    const one = prepare(file)
    const bunched = prepare(givers({ goals: [{ ...tithe, bunching: { years: 3 } }] }))
    const a = runDeterministic(one, fraKey(one)).rows!
    const b = runDeterministic(bunched, fraKey(bunched)).rows!
    for (const y of [2027, 2028, 2029])
      expect(b.find((r) => r.year === y)!.expenses).toBeCloseTo(a.find((r) => r.year === y)!.expenses, 6)
    // The bunched year itemizes three years' gifts at that year's prices, less the charitable floor of 0.5% of AGI
    // (FR-TAX-6, P.L. 119-21); the years between take the standard deduction.
    const d = (y: number) => b.find((r) => r.year === y)!.deduction
    expect(d(2027)).toBeCloseTo(3 * 15_000 - 0.005 * b.find((r) => r.year === 2027)!.agi, 4)
    expect(d(2028)).toBeCloseTo(a.find((r) => r.year === 2028)!.deduction, 6)
  })
})

describe('giving pledges [FR-GOAL-23, D: OQ-BLD-27]', () => {
  test('a total spread over the years, deductible each year', () => {
    const p = prepare(
      givers({
        goals: [
          {
            id: 'p',
            kind: 'giving-pledge',
            name: 'Building campaign',
            date: '2028-03',
            deductible: 'charity',
            pledge: { recipient: 'Church', total: 30_000, years: 3 },
          },
        ],
      }),
    )
    const n = p.goals[0]!.needs
    expect([n[1], n[2], n[3], n[4]]).toEqual([10_000, 10_000, 10_000, 0])
    expect(p.goals[0]!.pledge).toBe(true)
  })
})

describe('legacy [FR-GOAL-24, D: OQ-BLD-28]', () => {
  const legacy = (amount: number, hardFloor: boolean) => ({
    id: 'l',
    kind: 'legacy' as const,
    name: 'Legacy',
    amount,
    importance: 'nice' as const,
    legacy: { hardFloor },
  })
  test('a soft target is reported as met or not; a hard floor fails paths that end below it', () => {
    const soft = prepare(givers({ goals: [legacy(50_000_000, false)] }))
    const hard = prepare(givers({ goals: [legacy(50_000_000, true)] }))
    const met = prepare(givers({ goals: [legacy(1_000, true)] }))
    const s = runDeterministic(soft, fraKey(soft)).summary
    expect(s.goals!.paidInFull[0]).toBe(0)
    expect(s.goals!.mustHavesMet).toBe(true)
    expect(s.legacyFloorMissed).toBeUndefined()
    const h = runDeterministic(hard, fraKey(hard)).summary
    expect(h.legacyFloorMissed).toBe(true)
    expect(runDeterministic(met, fraKey(met)).summary.goals!.paidInFull[0]).toBe(1)
    // Monte Carlo counts the missed floor as a failure.
    const sh = runShard(hard, { seed: 1, pathStart: 0, pathEnd: 20, candidates: [fraKey(hard)] })
    expect(candidateMetrics(sh[0]!).successProb).toBe(0)
    const ss = runShard(soft, { seed: 1, pathStart: 0, pathEnd: 20, candidates: [fraKey(soft)] })
    expect(candidateMetrics(ss[0]!).successProb).toBe(1)
  })
})

describe('windfall giving [FR-GOAL-25]', () => {
  test('a share of a bonus is given in its year, deductible', () => {
    const f = givers({
      work: {
        person1: {
          salary: 150_000,
          realGrowth: 0,
          retireAt: '2040-04',
          bonuses: [{ amount: 20_000, date: '2029-03' }],
        },
        person2: { salary: 50_000, realGrowth: 0, retireAt: '2040-04' },
      },
      goals: [{ id: 'w', kind: 'windfall-giving', name: 'Windfalls', windfall: { share: 0.1 }, deductible: 'charity' }],
    })
    const p = prepare(f)
    const rows = runDeterministic(p, fraKey(p)).rows!
    const y = rows.find((r) => r.year === 2029)!
    // The bonus grows with inflation (no real wage growth) from January 2027 to March 2029.
    expect(y.goals![0]!.need).toBeCloseTo(0.1 * 20_000 * 1.025 ** (26 / 12), 2)
    expect(rows.find((r) => r.year === 2028)!.goals![0]!.need).toBe(0)
  })
})
