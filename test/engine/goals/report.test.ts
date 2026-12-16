import { describe, expect, test } from 'bun:test'
import type { EngineGoal } from '@/engine/goals/model.ts'
import {
  AT_RISK,
  goalStats,
  handOffYear,
  mustHavesFunded,
  ON_TRACK,
  requiredContribution,
  shareAtLeast,
  statusOf,
  timeline,
} from '@/engine/goals/report.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import type { GoalDetail } from '@/engine/sim/monteCarlo.ts'

// The goal report [FR-BLD-5, RPT-BLD-1, RPT-BLD-2, RPT-BLD-7], on fabricated Monte Carlo results with known answers
// [test coverage review 2026-12-16, T1].

const goal = (o: Partial<EngineGoal>): EngineGoal =>
  ({
    index: 0,
    fund: 0,
    contribution: { plan: 'level' },
    growth: { kind: 'price' },
    expectedReturn: 0.04,
    startReserve: 0,
    needs: new Float64Array(),
    firstNeedYear: null,
    lastNeedYear: null,
    dateYM: null,
    ...o,
  }) as unknown as EngineGoal

/** One goal's results over `paths` paths and `years` years. */
function detail(
  paths: number,
  years: number,
  per: (p: number) => { paid: 0 | 1; fromReserve: number; atDate?: number; need?: number; unpaid?: number },
  reserve: (p: number, y: number) => number = () => 0,
): GoalDetail {
  const d: GoalDetail = {
    count: 1,
    paid: new Uint8Array(paths),
    fromReserve: new Float32Array(paths),
    reserveAtDate: new Float32Array(paths).fill(Number.NaN),
    reserve: new Float32Array(paths * years),
    need: new Float32Array(paths),
    unpaid: new Float32Array(paths),
    mustHaves: new Uint8Array(paths),
  }
  for (let p = 0; p < paths; p++) {
    const r = per(p)
    d.paid[p] = r.paid
    d.fromReserve[p] = r.fromReserve
    if (r.atDate !== undefined) d.reserveAtDate[p] = r.atDate
    d.need[p] = r.need ?? 0
    d.unpaid[p] = r.unpaid ?? 0
    for (let y = 0; y < years; y++) d.reserve[p * years + y] = reserve(p, y)
  }
  return d
}

describe('status', () => {
  test('on track from 80%, at risk from 50%, off track below', () => {
    expect([ON_TRACK, AT_RISK]).toEqual([0.8, 0.5])
    expect(statusOf(1)).toBe('on-track')
    expect(statusOf(0.8)).toBe('on-track')
    expect(statusOf(0.7999)).toBe('at-risk')
    expect(statusOf(0.5)).toBe('at-risk')
    expect(statusOf(0.4999)).toBe('off-track')
    expect(statusOf(0)).toBe('off-track')
  })
})

describe('the chance a goal is fully funded', () => {
  test('a goal saved for in its own fund is funded when the reserve pays 99% or more of its needs', () => {
    // Paths 0–5 pay 100%, 99.5% (within 1%), 99%; paths 6–9 pay 98% (more than 1% short). All are paid in full from
    // some source, so only the reserve test separates them.
    const shares = [1, 1, 1, 1, 0.995, 0.99, 0.98, 0.98, 0.98, 0.98]
    const s = goalStats(
      detail(10, 1, (p) => ({ paid: 1, fromReserve: shares[p]! })),
      10,
      1,
      2026,
      goal({}),
    )
    expect(s.probability).toBeCloseTo(0.6, 9)
    expect(s.status).toBe('at-risk')
    expect(s.paidProb).toBe(1)
    expect(s.fromReserve).toBeCloseTo(shares.reduce((a, b) => a + b) / 10, 6)
  })

  test('a goal paid as it falls due is funded when the path pays it in full', () => {
    // No fund, or a fund with no plan to save: the reserve share doesn't count.
    for (const g of [goal({ fund: -1 }), goal({ contribution: { plan: 'none' } as EngineGoal['contribution'] })]) {
      const s = goalStats(
        detail(4, 1, (p) => ({ paid: p < 3 ? 1 : 0, fromReserve: 0 })),
        4,
        1,
        2026,
        g,
      )
      expect(s.probability).toBe(0.75)
      expect(s.status).toBe('at-risk')
    }
  })

  test('every path, no path', () => {
    const all = goalStats(
      detail(5, 1, () => ({ paid: 1, fromReserve: 1 })),
      5,
      1,
      2026,
      goal({}),
    )
    const none = goalStats(
      detail(5, 1, () => ({ paid: 0, fromReserve: 0.2 })),
      5,
      1,
      2026,
      goal({}),
    )
    expect([all.probability, all.status]).toEqual([1, 'on-track'])
    expect([none.probability, none.status]).toEqual([0, 'off-track'])
  })

  test('need and unpaid are path means', () => {
    const s = goalStats(
      detail(4, 1, (p) => ({ paid: 0, fromReserve: 0, need: 10_000, unpaid: p * 1_000 })),
      4,
      1,
      2026,
      goal({ fund: -1 }),
    )
    expect(s.need).toBe(10_000)
    expect(s.unpaid).toBe(1_500)
  })
})

describe('the reserve', () => {
  test('at the goal’s date: percentiles over the paths that reach it', () => {
    // Paths 0–8 reach the date with 1,000…9,000; path 9 doesn't (NaN) and is left out.
    const s = goalStats(
      detail(10, 1, (p) => ({ paid: 1, fromReserve: 1, ...(p < 9 ? { atDate: (p + 1) * 1_000 } : {}) })),
      10,
      1,
      2026,
      goal({}),
    )
    expect(s.reserveAtDate!.p50).toBeCloseTo(5_000, 6)
  })

  test('none for a goal without a fund', () => {
    const s = goalStats(
      detail(3, 2, () => ({ paid: 1, fromReserve: 1, atDate: 1 })),
      3,
      2,
      2026,
      goal({ fund: -1 }),
    )
    expect(s.reserveAtDate).toBeNull()
    expect(s.reserve).toEqual([])
  })

  test('by year: one point a year, its median across paths', () => {
    // Year y on path p holds (p + 1) × 100 + y: the median of paths 0–10 is path 5's value. (A year needs at least
    // 10 paths still alive to be shown.)
    const s = goalStats(
      detail(
        11,
        3,
        () => ({ paid: 1, fromReserve: 1 }),
        (p, y) => (p + 1) * 100 + y,
      ),
      11,
      3,
      2026,
      goal({}),
    )
    expect(s.reserve.map((pt) => pt.year)).toEqual([2026, 2027, 2028])
    expect(s.reserve.map((pt) => pt.p50)).toEqual([600, 601, 602])
  })
})

test('must-haves: the share of paths that pay every must-have goal', () => {
  const d = detail(4, 1, () => ({ paid: 1, fromReserve: 1 }))
  d.mustHaves.set([1, 1, 1, 0])
  expect(mustHavesFunded(d, 4)).toBe(0.75)
  expect(mustHavesFunded(d, 0)).toBe(0)
})

describe('what it takes [FR-BLD-5]', () => {
  const prep = {
    scenario: { assumptions: { inflation: { mean: 0.025 } }, healthcare: { medicalInflationSpread: 0.02 } },
  } as unknown as Prepared

  test('a need in today’s dollars, planned at inflation: the gap over the years until it, discounted', () => {
    // A $10,000 need (today's dollars, growing with prices) in year 3, a fund expected to earn 4%: it's planned at
    // inflation (2.5%), so the need's value now is $10,000. Less a $2,000 reserve, the $8,000 gap is saved in years
    // 0, 1 and 2: c × (1 + 1/1.025 + 1/1.025²) = 8,000 → c = 8,000 / 2.927424 = 2,732.78.
    const g = goal({ needs: Float64Array.from([0, 0, 0, 10_000]), firstNeedYear: 2029, startReserve: 2_000 })
    expect(requiredContribution(prep, g)!).toBeCloseTo(8_000 / (1 + 1 / 1.025 + 1 / 1.025 ** 2), 6)
    expect(requiredContribution(prep, g)!).toBeCloseTo(2_732.78, 2)
  })

  test('nothing when the reserve already covers it; null without a fund or needs', () => {
    expect(
      requiredContribution(
        prep,
        goal({ needs: Float64Array.from([0, 5_000]), firstNeedYear: 2027, startReserve: 6_000 }),
      ),
    ).toBe(0)
    expect(
      requiredContribution(prep, goal({ fund: -1, needs: Float64Array.from([0, 5_000]), firstNeedYear: 2027 })),
    ).toBeNull()
    expect(requiredContribution(prep, goal({ needs: new Float64Array() }))).toBeNull()
  })
})

describe('the timeline', () => {
  const person = (present: boolean, retireYM: number | null) => ({ present, retireYM })
  const prep = (people: ReturnType<typeof person>[], goals: EngineGoal[]) =>
    ({ baseYear: 2026, people, goals }) as unknown as Prepared

  test('the hand-off is the later adult’s retirement year', () => {
    expect(handOffYear(prep([person(true, 2030 * 12 + 5), person(true, 2033 * 12)], []))).toBe(2033)
    expect(handOffYear(prep([person(true, 2030 * 12), person(false, 2040 * 12)], []))).toBe(2030)
    expect(handOffYear(prep([person(true, null)], []))).toBeNull()
  })

  test('each goal’s phase, from its first and last need', () => {
    const p = prep(
      [person(true, 2035 * 12)],
      [
        goal({ firstNeedYear: 2030, lastNeedYear: 2034 }),
        goal({ firstNeedYear: 2033, lastNeedYear: 2037 }),
        goal({ firstNeedYear: 2035, lastNeedYear: 2040 }),
        goal({ dateYM: 2031 * 12 + 6 }),
      ],
    )
    expect(timeline(p).map((t) => [t.start, t.end, t.phase])).toEqual([
      [2030, 2034, 'working'],
      [2033, 2037, 'both'],
      [2035, 2040, 'retirement'],
      [2031, 2031, 'working'],
    ])
    // Without a work model, everything is retirement.
    expect(timeline(prep([person(true, null)], [goal({ firstNeedYear: 2030 })]))[0]!.phase).toBe('retirement')
  })
})

test('the share of paths at or above a need, among those alive that year', () => {
  // 3 paths × 2 years; path 2 is gone in year 1.
  const series = new Float32Array([100, 200, 50, 300, 80, Number.NaN])
  expect(shareAtLeast(series, 3, 2, 0, 80)).toBeCloseTo(2 / 3, 9)
  expect(shareAtLeast(series, 3, 2, 1, 250)).toBe(0.5)
  expect(shareAtLeast(series, 3, 2, 2, 0)).toBeNull()
  expect(shareAtLeast(new Float32Array([Number.NaN]), 1, 1, 0, 0)).toBeNull()
})
