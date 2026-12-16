import { describe, expect, test } from 'bun:test'
import { formatAge, formatYM, SsaAge } from '@/engine/core/dates.ts'
import { type CandidateMetrics, candidateMetrics, percentiles } from '@/engine/recommend/metrics.ts'
import { breakEvenAge, explain, recommend } from '@/engine/recommend/recommend.ts'
import type { CandidateSamples } from '@/engine/sim/monteCarlo.ts'

const m = (claim: number, successProb: number, p50: number, bequestProb = 1): CandidateMetrics => ({
  claim,
  paths: 100,
  successProb,
  bequestProb,
  terminal: { p10: p50 / 2, p25: p50 * 0.8, p50, p75: p50 * 1.2, p90: p50 * 1.5, mean: p50 },
  minLiquid: { p10: 0, p25: 0, p50: 0, p75: 0, p90: 0, mean: 0 },
  lifetimeSs: 0,
  pvSs: 0,
  lifetimeTax: 0,
  irmaa: 0,
  shortfall: 0,
  mustHavesProb: 1,
})
const o = { successFloor: 0.9, bequestFloor: 0.5, runnerUpTolerance: 0.02, bequestTarget: 0 }

describe('percentiles', () => {
  test('linear interpolation', () => {
    const p = percentiles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(p.p50).toBe(6)
    expect(p.p10).toBe(2)
    expect(p.mean).toBe(6)
  })
})

describe('recommend', () => {
  test('maximizes the median among candidates meeting the floor', () => {
    const r = recommend([m(1, 0.95, 100), m(2, 0.92, 120), m(3, 0.85, 200)], o)!
    expect(r.best.claim).toBe(2)
    expect(r.floorsMet).toBe(true)
    expect(r.qualifying).toEqual([1, 2])
  })
  test('runner-up range within tolerance', () => {
    const r = recommend([m(1, 0.95, 100), m(2, 0.95, 119), m(3, 0.95, 120), m(4, 0.95, 117.7)], o)!
    expect(r.runnerUp).toEqual([2, 3, 4])
  })
  test('falls back to the highest success probability', () => {
    const r = recommend([m(1, 0.7, 100), m(2, 0.8, 50), m(3, 0.6, 300)], o)!
    expect(r.best.claim).toBe(2)
    expect(r.floorsMet).toBe(false)
  })
  test('bequest floor applies when a target is set', () => {
    const r = recommend([m(1, 0.95, 100, 0.6), m(2, 0.95, 150, 0.4)], { ...o, bequestTarget: 200000 })!
    expect(r.best.claim).toBe(1)
  })
})

test('candidateMetrics from samples', () => {
  const s: CandidateSamples = {
    claim: 7,
    terminal: Float64Array.from([1, 2, 3, 4]),
    minLiquid: Float64Array.from([0, 0, 1, 1]),
    lifetimeSs: Float64Array.from([10, 10, 10, 10]),
    pvSs: Float64Array.from([5, 5, 5, 5]),
    lifetimeTax: Float64Array.from([1, 1, 1, 1]),
    irmaa: Float64Array.from([0, 0, 0, 0]),
    shortfall: Float64Array.from([0, 0, 0, 4]),
    depleted: Uint8Array.from([0, 0, 0, 1]),
    bequestMet: Uint8Array.from([1, 1, 0, 0]),
    lastYear: Uint16Array.from([2050, 2050, 2050, 2050]),
    mustHaves: Uint8Array.from([1, 1, 1, 0]),
  }
  const c = candidateMetrics(s)
  expect(c.mustHavesProb).toBe(0.75)
  expect(c.successProb).toBe(0.75)
  expect(c.bequestProb).toBe(0.5)
  expect(c.terminal.p50).toBe(2.5)
  expect(c.shortfall).toBe(1)
})

describe('break-even and explanation', () => {
  const age = new SsaAge('1966-05-02') // FRA 67, eligible at 62y0m
  test('70 vs 62 breaks even around age 80', () => {
    const be = breakEvenAge(age, 2000, age.attainMonth(62 * 12), age.attainMonth(70 * 12))!
    // 0.70*(m-0) = 1.24*(m-96) -> m = 220.4 months after 62 -> about 80y5m
    expect(Math.floor(be / 12)).toBe(80)
  })
  test('explanation mentions the best date and the survivor effect', () => {
    const fra = age.fraMonth
    const late = age.attainMonth(70 * 12)
    const r = recommend([m(fra, 0.95, 1_000_000), m(late, 0.96, 1_100_000)], o)!
    const lines = explain(
      r,
      [m(fra, 0.95, 1_000_000), m(late, 0.96, 1_100_000)],
      { describe: (c) => `${formatAge(age.ageAt(c))} (${formatYM(c)})`, fra, age },
      (x) => `$${Math.round(x / 1000)}k`,
    )
    expect(lines[0]).toContain('70y0m')
    expect(lines[0]).toContain('+$100k vs. claiming at full retirement age')
    expect(lines[1]).toContain('24% higher')
  })
})

// The explanation's other wordings [FR-REC-3, FR-RET-2; test coverage review 2026-12-16, T9].
describe('explanation when no date qualifies, and for a couple', () => {
  const age = new SsaAge('1966-05-02')
  const money = (x: number) => `$${Math.round(x / 1000)}k`
  const single = { describe: (c: number) => formatAge(age.ageAt(c)), fra: age.fraMonth, age }

  test('no date meets the floor: one line naming the safest date', () => {
    const metrics = [m(age.fraMonth, 0.7, 900_000), m(age.attainMonth(70 * 12), 0.8, 800_000)]
    const r = recommend(metrics, o)!
    expect(explain(r, metrics, single, money)).toEqual([
      'No claiming date meets the success floor. Claiming at 70y0m gives the highest probability of never running out of savings: 80%.',
    ])
  })

  test('without a qualifying date, a tie in success goes to the higher median', () => {
    const r = recommend([m(1, 0.8, 100), m(2, 0.8, 300), m(3, 0.8, 200)], o)!
    expect(r).toMatchObject({ floorsMet: false, qualifying: [], runnerUp: [] })
    expect(r.best.claim).toBe(2)
  })

  test('a date worse than full retirement age is shown with a minus, and an earlier claim’s lower benefit', () => {
    // FRA itself fails the floor, so the best qualifying date (62) has the lower median.
    const early = age.attainMonth(62 * 12)
    const metrics = [m(age.fraMonth, 0.85, 1_000_000), m(early, 0.92, 950_000)]
    const lines = explain(recommend(metrics, o)!, metrics, single, money)
    expect(lines[0]).toContain('−$50k vs. claiming at full retirement age')
    // 70% of the benefit at 62 for an FRA of 67 (SSA, https://www.ssa.gov/benefits/retirement/planner/agereduction.html).
    expect(lines[1]).toContain('30% lower than at full retirement age')
    expect(lines[2]).toBe(
      'Success probability 92% (vs. 85% at full retirement age); 10th-percentile terminal wealth $475k.',
    )
  })

  test('for a couple: no survivor line, and the flat optimum counted in pairs', () => {
    const pair = { describe: (c: number) => `pair ${c}`, fra: 1, age: null }
    const metrics = [m(1, 0.95, 1_000_000), m(2, 0.95, 1_010_000), m(3, 0.95, 1_005_000), m(4, 0.95, 500_000)]
    const lines = explain(recommend(metrics, o)!, metrics, pair, money)
    expect(lines).toEqual([
      "Claiming at pair 2 maximizes median after-tax terminal wealth ($1010k, in today's dollars): +$10k vs. claiming at full retirement age.",
      'Success probability 95% (vs. 95% at full retirement age); 10th-percentile terminal wealth $505k.',
      '3 pairs of claiming dates are within the runner-up tolerance — the optimum is flat.',
    ])
  })

  test('for one person, the flat optimum is a range of dates', () => {
    const a = age.attainMonth(68 * 12)
    const b = age.attainMonth(69 * 12)
    const metrics = [m(b, 0.95, 1_000_000), m(a, 0.95, 995_000)]
    const lines = explain(recommend(metrics, o)!, metrics, single, money)
    expect(lines.at(-1)).toBe('Every date from 68y0m to 69y0m is within the runner-up tolerance — the optimum is flat.')
  })

  test('the inheritance note says when the other recommendation meets no floor', () => {
    const a = recommend([m(age.fraMonth, 0.95, 100)], o)!
    const b = recommend([m(age.fraMonth + 12, 0.5, 100)], o)!
    expect(inheritanceNote(a, b, single.describe)).toBe(
      'Without the expected inheritances the recommendation would be 68y0m (no date meets the success floor).',
    )
    expect(inheritanceNote(a, null, single.describe)).toBeNull()
  })
})

import { coarseCandidates, refineCandidates } from '@/engine/recommend/grid.ts'

describe('coarse→fine grid', () => {
  const all = Array.from({ length: 33 }, (_, i) => 1000 + 3 * i)
  test('yearly points plus FRA and the last', () => {
    const c = coarseCandidates(all, 1060)
    expect(c[0]).toBe(1000)
    expect(c).toContain(1012)
    expect(c).toContain(1060)
    expect(c.at(-1)).toBe(1096)
    expect(c.length).toBe(9)
  })
  test('refinement fills the quarters within a year of the best', () => {
    const c = coarseCandidates(all, 1060)
    expect(refineCandidates(all, new Set(c), 1048)).toEqual([1039, 1042, 1045, 1051, 1054, 1057])
  })
  test('short lists are evaluated in full', () => expect(coarseCandidates(all.slice(0, 10), 1009)).toHaveLength(10))
})

import { accountMedians, fanSummary } from '@/engine/recommend/fan.ts'

test('fan summary percentiles per year, ignoring ended paths', () => {
  const paths = 20
  const years = 3
  const liquid = new Float32Array(paths * years)
  for (let p = 0; p < paths; p++) {
    liquid[p * years] = p
    liquid[p * years + 1] = p * 2
    liquid[p * years + 2] = p < 15 ? Number.NaN : 1
  }
  const f = fanSummary(liquid, paths, years, 2027)
  expect(f.length).toBe(2) // year 3 has only 5 live paths (< 10)
  expect(f[0]!.p50).toBe(9.5)
  expect(f[1]!.p90).toBeCloseTo(34.2, 6)
  const m = accountMedians(Float32Array.from([1, 10, 3, 30]), 2, 1, 2, 2027, 5)
  expect(m[0]).toEqual({ year: 2027, values: [2, 20] })
})

import { inheritanceNote } from '@/engine/recommend/recommend.ts'

test('inheritance note says whether the date changes', () => {
  const age = new SsaAge('1966-05-02')
  const a = recommend([m(age.fraMonth, 0.95, 100)], o)!
  const b = recommend([m(age.fraMonth + 12, 0.95, 100)], o)!
  const describe = (c: number) => formatAge(age.ageAt(c))
  expect(inheritanceNote(a, a, describe)).toContain('the same')
  expect(inheritanceNote(a, b, describe)).toContain('would be 68y0m')
})

import { sensitivityVariants } from '@/engine/recommend/sensitivity.ts'
import { Scenario } from '@/schema/model.ts'

test('sensitivity variants cover longevity, returns, trust fund, future tax and inheritances', () => {
  const s = Scenario.parse({
    id: 'x',
    name: 'x',
    inheritances: [{ label: 'm', heir: 'person1', decedentBirthDate: '1940-01-01' }],
  })
  const v = sensitivityVariants(s)
  expect(new Set(v.map((x) => x.factor))).toEqual(
    new Set(['Longevity', 'Returns', 'Trust fund', 'Future tax', 'Inheritances']),
  )
  const up = v.find((x) => x.label === '+3 points from 2030')!.apply(s).assumptions.futureTax
  expect(up).toEqual({ rateIncrease: 0.03, fromYear: 2030, indexingGap: 0 })
  const creep = {
    ...s,
    assumptions: { ...s.assumptions, futureTax: { rateIncrease: 0.05, fromYear: 2035, indexingGap: 0.01 } },
  }
  const cur = v.find((x) => x.label === 'Current law')!.apply(creep).assumptions.futureTax
  expect(cur).toMatchObject({ rateIncrease: 0, indexingGap: 0 })
  const l75 = v.find((x) => x.label === 'Both live to 75')!.apply(s)
  expect(l75.assumptions.mortality).toMatchObject({ mode: 'fixed', deathAge: { person1: 75, person2: 75 } })
  expect(v.find((x) => x.label === '+2% a year')!.apply(s).assumptions.returns.realReturnShift).toBeCloseTo(0.02, 10)
  expect(sensitivityVariants(Scenario.parse({ id: 'y', name: 'y' })).some((x) => x.factor === 'Inheritances')).toBe(
    false,
  )
})
