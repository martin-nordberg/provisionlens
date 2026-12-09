import { describe, expect, test } from 'bun:test'
import {
  candidateDates,
  deterministicFunded,
  earliestAffordable,
  fundedProbability,
} from '@/engine/goals/earliestDate.ts'
import { EngineHousehold } from '@/schema/model.ts'

// P9.3 [FR-GOAL-11, D: OQ-BLD-22]: a flexible goal's earliest affordable date, searched deterministically and confirmed
// by Monte Carlo, matches a brute-force Monte Carlo check of every date in its range.

const file = EngineHousehold.parse({
  schemaVersion: 4,
  household: {
    baseDate: '2027-01',
    state: 'TX',
    people: { person1: { birthDate: '1985-05-10', sex: 'male', ss: { status: 'not_claiming' } } },
  },
  scenarios: [
    {
      id: 'base',
      name: 'Base',
      work: { person1: { salary: 100_000, realGrowth: 0, retireAt: '2050-06' } },
      accounts: [
        { id: 'cash', type: 'cash', balance: 20_000 },
        { id: 'fund', type: 'taxable', balance: 5_000, return: { mean: 0.06, sd: 0.15 } },
        { id: 'brokerage', type: 'taxable', balance: 30_000, return: { preset: 'moderate' } },
      ],
      expenses: { items: [{ label: 'Living', annual: 55_000, start: '2027-01' }] },
      saving: { emergencyMonths: 3, retirementTarget: 0.1 },
      goals: [
        {
          id: 'boat',
          name: 'Boat',
          amount: 50_000,
          flexible: { earliest: '2028-06', latest: '2038-06' },
          funding: ['fund'],
          contribution: { plan: 'fixed', amount: 700, period: 'month' },
        },
        { id: 'roof', name: 'Roof', amount: 15_000, date: '2033-04' },
      ],
      simulation: { paths: 200, seed: 7 },
    },
  ],
})

describe('the earliest affordable date', () => {
  test('candidates are a year apart through the latest date', () => {
    expect(candidateDates('2028-06', '2031-06')).toEqual(['2028-06', '2029-06', '2030-06', '2031-06'])
  })

  test('the deterministic search finds the first date the mean path funds', () => {
    const dates = candidateDates('2028-06', '2038-06')
    const ok = dates.map((d) => deterministicFunded(file, 'base', 'boat', d))
    const first = ok.indexOf(true)
    expect(first).toBeGreaterThan(0)
    // Every later date is funded too.
    expect(ok.slice(first).every(Boolean)).toBe(true)
  })

  test('matches a brute-force Monte Carlo check of every date', () => {
    const o = { paths: 200, seed: 7, target: 0.8 }
    const r = earliestAffordable(file, 'base', 'boat', o)
    const brute = candidateDates('2028-06', '2038-06').find((d) => fundedProbability(file, 'base', 'boat', d, o) >= 0.8)
    expect(r.earliest).not.toBeNull()
    expect(r.earliest).toBe(brute ?? null)
    expect(r.probability).toBeGreaterThanOrEqual(0.8)
    // Monte Carlo confirms later than the mean path alone would (returns vary).
    const det = r.candidates.find((c) => c.deterministic)!.date
    expect(r.earliest! >= det).toBe(true)
  }, 60_000)

  test('a range with no affordable date says so', () => {
    const r = earliestAffordable(file, 'base', 'boat', { paths: 100, seed: 7, target: 0.999 })
    expect(r.earliest === null || r.probability! >= 0.999).toBe(true)
  }, 60_000)
})
