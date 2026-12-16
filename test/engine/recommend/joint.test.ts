import { describe, expect, test } from 'bun:test'
import { prepare } from '@/engine/model/prepare.ts'
import { claimsOf, describeClaim, encodePair, fraKey, isPair } from '@/engine/recommend/claims.ts'
import { JOINT_SHORT_LIST, jointPrefilter } from '@/engine/recommend/joint.ts'
import { candidateMetrics } from '@/engine/recommend/metrics.ts'
import { recommend } from '@/engine/recommend/recommend.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { runShard } from '@/engine/sim/monteCarlo.ts'
import { EngineHousehold } from '@/schema/model.ts'

// FR-RET-2, FR-RET-3, NFR-SIM-4: the joint claiming search. A synthetic two-earner household with deterministic
// returns and fixed death ages, so every Monte Carlo path is the deterministic path and the exhaustive search over
// all quarterly pairs gives the known best pair.

const record = (from: number, amount: number) =>
  Array.from({ length: 35 }, (_, i) => ({ year: from + i, amount: amount * 1.03 ** i }))

function household(birth2: string) {
  return EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      people: {
        person1: {
          name: 'Lee',
          birthDate: '1964-04-10',
          sex: 'male',
          ss: { status: 'not_claiming' },
          earningsRecord: record(1988, 55_000),
        },
        person2: {
          name: 'Ari',
          birthDate: birth2,
          sex: 'female',
          ss: { status: 'not_claiming' },
          earningsRecord: record(1990, 25_000),
        },
      },
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        trustFund: { preset: 'none' },
        accounts: [
          { type: 'traditional_ira', owner: 'person1', balance: 700_000 },
          { type: 'taxable', balance: 300_000 },
        ],
        expenses: { items: [{ label: 'Living', annual: 60_000, start: '2027-01', perPerson: true }] },
        assumptions: {
          returns: { model: 'deterministic' },
          mortality: { mode: 'fixed', deathAge: { person1: 92, person2: 95 } },
        },
        simulation: { paths: 100 },
      },
    ],
  })
}

describe('joint claiming search', () => {
  const prep = prepare(household('1965-09-20'))

  test('both adults within 10 years of 62 are searched, in quarterly pairs', () => {
    expect(prep.claimants).toEqual([0, 1])
    expect(prep.pairCandidates.every(isPair)).toBe(true)
    expect(prep.pairCandidates.length).toBeGreaterThan(400)
    const key = encodePair(prep.people[0].age.fraMonth, prep.people[1].age.fraMonth)
    expect(fraKey(prep)).toBe(key)
    expect(claimsOf(prep, key)).toEqual([prep.people[0].age.fraMonth, prep.people[1].age.fraMonth])
    expect(describeClaim(prep, key)).toMatch(/^Lee 67y0m \(2031-04\), Ari 67y0m \(2032-09\)$/)
  })

  test('the prefilter keeps the exhaustive best, and Monte Carlo on the short list finds it, within budget', () => {
    const exhaustive = prep.pairCandidates
      .map((key) => ({ key, s: runDeterministic(prep, key, false).summary }))
      .filter((x) => x.s.depletedYear === null)
      .reduce((a, b) => (b.s.terminalRealAfterTax > a.s.terminalRealAfterTax ? b : a))
    const started = performance.now()
    const short = jointPrefilter(prep)
    const prefilterMs = performance.now() - started
    expect(short.length).toBeLessThanOrEqual(JOINT_SHORT_LIST + 1)
    expect(short).toContain(exhaustive.key)
    expect(short).toContain(fraKey(prep))
    const samples = runShard(prep, { seed: 1, pathStart: 0, pathEnd: 20, candidates: short })
    const rec = recommend(samples.map(candidateMetrics), { ...prep.scenario.objective, bequestTarget: 0 })!
    expect(rec.best.claim).toBe(exhaustive.key)
    // Spousal benefits work both ways: the pair differs from both claiming at FRA.
    expect(rec.best.claim).not.toBe(fraKey(prep))
    expect(prefilterMs).toBeLessThan(10_000)
  }, 30_000)

  test('an adult more than 10 years before 62 isn’t searched: their claim is an assumption at FRA', () => {
    const young = prepare(household('1980-09-20'))
    expect(young.claimants).toEqual([0])
    expect(young.pairCandidates).toEqual([])
    expect(claimsOf(young, young.candidates[0]!)[1]).toBe(young.people[1].age.fraMonth)
  })
})
