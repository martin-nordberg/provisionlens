import { describe, expect, test } from 'bun:test'
import { parseYM } from '@/engine/core/dates.ts'
import { earliestRetirement, fiAnalysis, retirementSuccess, withRetirementAt } from '@/engine/goals/independence.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold, type EngineHouseholdInput } from '@/schema/model.ts'

// P9.9 [FR-GOAL-20, FR-GOAL-21, FR-GOAL-30, FR-GOAL-33 to FR-GOAL-35, FR-RET-8, D: OQ-BLD-20, D: OQ-BLD-26, D: OQ-BLD-33,
// RPT-BLD-9, RPT-RET-3]: the financial independence target from the plan's spending, with the bridge check; the
// earliest retirement date for both adults; the shape of retirement.

const couple = (over: Partial<EngineHouseholdInput['scenarios'][number]> = {}) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: {
        person1: { birthDate: '1982-04-10', sex: 'female', ss: { status: 'not_claiming' } },
        person2: { birthDate: '1980-09-02', sex: 'male', ss: { status: 'not_claiming' } },
      },
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        work: {
          person1: { salary: 120_000, realGrowth: 0, retireAt: '2047-04' },
          person2: { salary: 90_000, realGrowth: 0, retireAt: '2045-09' },
        },
        accounts: [
          { id: 'cash', type: 'cash', balance: 40_000 },
          { id: 'k1', type: 'traditional_401k', owner: 'person1', balance: 300_000 },
          { id: 'k2', type: 'traditional_401k', owner: 'person2', balance: 250_000 },
          { id: 'brokerage', type: 'taxable', balance: 200_000 },
        ],
        expenses: { items: [{ label: 'Living', annual: 80_000, start: '2027-01' }] },
        assumptions: { mortality: { mode: 'fixed' } },
        simulation: { paths: 100, seed: 11 },
        ...over,
      },
    ],
  })

describe('the financial independence target [FR-GOAL-20, D: OQ-BLD-26]', () => {
  const file = couple()
  const date = parseYM('2040-01')
  const fi = fiAnalysis(file, 'base', date)

  test('is the plan’s net spending after the date, discounted at the savings’ expected real return', () => {
    const prep = prepare(withRetirementAt(file, 'base', '2040-01'), 'base')
    const rows = runDeterministic(prep, fraKey(prep)).rows!
    let pv = 0
    for (const r of rows) {
      if (r.year < 2040) continue
      const net = (r.expenses + r.healthcare + r.totalTax - r.ss[0] - r.ss[1] - r.otherIncome - r.earnings) / r.price
      pv += net / (1 + fi.realRate) ** (r.year - 2040)
    }
    expect(fi.required).toBeCloseTo(pv, 4)
    expect(fi.realRate).toBeGreaterThan(0)
    // Wages stop at the date: no earnings from 2040.
    expect(rows.filter((r) => r.year >= 2040).every((r) => r.earnings === 0)).toBe(true)
  })

  test('it follows the plan’s spending, unlike the rule of thumb beside it', () => {
    const more = fiAnalysis(
      couple({ expenses: { items: [{ label: 'Living', annual: 100_000, start: '2027-01' }] } }),
      'base',
      date,
    )
    expect(more.required).toBeGreaterThan(fi.required + 300_000)
    // 25 × the first full year's spending (no healthcare in this household).
    expect(fi.ruleOfThumb).toBeCloseTo(25 * 80_000, 4)
  })

  test('the bridge: cash, taxable and Roth money against the years before 59½ and Social Security', () => {
    // Person 1 reaches 59½ in late 2041; Social Security starts at full retirement age (2047 and 2047).
    expect(fi.bridge.endYear).toBe(2047)
    expect(fi.bridge.need).toBeGreaterThan(0)
    expect(fi.bridge.need).toBeLessThan(fi.required)
    // Moving the taxable money into a 401(k) leaves less within reach.
    const locked = fiAnalysis(
      couple({
        accounts: [
          { id: 'cash', type: 'cash', balance: 40_000 },
          { id: 'k1', type: 'traditional_401k', owner: 'person1', balance: 500_000 },
          { id: 'k2', type: 'traditional_401k', owner: 'person2', balance: 250_000 },
        ],
      }),
      'base',
      date,
    )
    expect(locked.bridge.accessible).toBeLessThan(fi.bridge.accessible)
  })
})

describe('the earliest retirement date for each adult [FR-RET-8, RPT-RET-3]', () => {
  const file = couple()
  test('matches a brute-force check of every year, for both adults and several thresholds', () => {
    const o = { paths: 100, seed: 11 }
    for (const person of ['person1', 'person2'] as const) {
      const r = earliestRetirement(file, 'base', person, [0.5, 0.8], o)
      expect(r.results).toHaveLength(2)
      for (const res of r.results) {
        const brute = r.checked.find(
          (c) => retirementSuccess(file, 'base', person, c.date, o.paths, o.seed) >= res.threshold,
        )
        expect(res.date).toBe(brute?.date ?? null)
      }
      // A higher threshold is never earlier.
      const [a, b] = r.results
      if (a!.date && b!.date) expect(b!.date >= a!.date).toBe(true)
    }
  }, 120_000)
})

describe('the shape of retirement', () => {
  test('a travel phase from the hand-off, stepping down at an age [FR-GOAL-30]', () => {
    const p = prepare(
      couple({
        goals: [
          {
            id: 't',
            kind: 'travel-phase',
            name: 'Travel',
            amount: 20_000,
            endAge: 85,
            travel: { stepDownAge: 75, stepDownTo: 0.5 },
          },
        ],
      }),
    )
    const n = p.goals[0]!.needs
    // The hand-off is the later adult's retirement: Person 1's, April 2047.
    expect(n[2046 - 2027]).toBe(0)
    expect(n[2047 - 2027]).toBeCloseTo((20_000 * 9) / 12, 6)
    expect(n[2048 - 2027]).toBe(20_000)
    // Person 1 turns 75 in April 2057.
    expect(n[2057 - 2027]).toBeCloseTo((20_000 * 3 + 10_000 * 9) / 12, 6)
    expect(n[2058 - 2027]).toBe(10_000)
    expect(n[2068 - 2027]).toBe(0)
  })

  test('a long-term care reserve is built to its amount by its date and held [FR-GOAL-33]', () => {
    const p = prepare(
      couple({
        accounts: [
          { id: 'cash', type: 'cash', balance: 40_000 },
          { id: 'ltc', type: 'taxable', balance: 0, return: { mean: 0.025, sd: 0 } },
          { id: 'brokerage', type: 'taxable', balance: 200_000 },
        ],
        goals: [
          {
            id: 'ltc',
            kind: 'ltc-reserve',
            name: 'Care',
            amount: 100_000,
            date: '2042-01',
            reserveTarget: true,
            funding: ['ltc'],
          },
        ],
        assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } },
      }),
    )
    const r = runDeterministic(p, fraKey(p))
    expect(r.summary.goals!.paidInFull[0]).toBe(1)
    expect(r.summary.goals!.reserveAtDate[0]).toBeGreaterThan(99_000)
    // Still held afterwards (nothing spends it).
    const later = r.rows!.find((x) => x.year === 2050)!.goals![0]!
    expect(later.reserve / r.rows!.find((x) => x.year === 2050)!.price).toBeGreaterThan(99_000)
  })

  test('downsizing sells the home at its date and moves to rent in another state [FR-GOAL-34]', () => {
    const f = couple({
      home: { value: 500_000, basis: 200_000, appreciation: { mean: 0.03, sd: 0 } },
      goals: [
        {
          id: 'd',
          kind: 'downsizing',
          name: 'Move',
          date: '2050-06',
          downsize: { replacementCost: 0, rentAfter: 24_000, state: 'FL' },
        },
      ],
      assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } },
    })
    const p = prepare(f)
    expect(p.properties[0]!.sale).toMatchObject({ mode: 'planned', month: parseYM('2050-06') })
    const rows = runDeterministic(p, fraKey(p)).rows!
    expect(rows.find((r) => r.year === 2049)!.homeEquity!).toBeGreaterThan(0)
    expect(rows.find((r) => r.year === 2050)!.homeEquity).toBe(0)
    expect(rows.find((r) => r.year === 2051)!.state).toBe('FL')
    expect(p.expenses.some((e) => e.label === 'Move: rent')).toBe(true)
  })

  test('phased retirement: part-time pay before full retirement [FR-GOAL-21]', () => {
    const p = prepare(
      couple({
        goals: [
          {
            id: 'ph',
            kind: 'phased-retirement',
            name: 'Part time',
            date: '2044-01',
            end: '2047-03',
            phased: { person: 'person1', share: 0.5 },
          },
        ],
      }),
    )
    const w = (y: number) => p.people[0].earnings.find((r) => r.year === y)!.wages
    expect(w(2045) / w(2043)).toBeCloseTo(0.5 * 1.025 ** 2, 3)
  })

  test('an optional real decline in spending per year of retirement [D: OQ-BLD-33]', () => {
    const flat = prepare(couple({ assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } } }))
    const decl = prepare(
      couple({
        assumptions: {
          returns: { model: 'deterministic' },
          mortality: { mode: 'fixed' },
          retirementSpendingDecline: 0.01,
        },
      }),
    )
    expect(decl.retireYear).toBe(2047)
    const e = (p: typeof flat, y: number) => runDeterministic(p, fraKey(p)).rows!.find((r) => r.year === y)!.expenses
    expect(e(decl, 2047)).toBeCloseTo(e(flat, 2047), 6)
    expect(e(decl, 2057) / e(flat, 2057)).toBeCloseTo(0.99 ** 10, 9)
  })
})
