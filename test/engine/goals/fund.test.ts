import { describe, expect, test } from 'bun:test'
import { parseYM } from '@/engine/core/dates.ts'
import { goalNeeds } from '@/engine/goals/model.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold, type EngineHouseholdInput, Goal } from '@/schema/model.ts'

// P9.1 [FR-GOAL-1, FR-GOAL-10, FR-GOAL-36 to FR-GOAL-39, FR-RET-9, D: OQ-BLD-28, D: OQ-BLD-31]: goals funded by the
// waterfall while working and by withdrawals in retirement; must-haves counting toward success.

const people = {
  birth: [
    { year: 1990, month: 6, day: 1 },
    { year: 1990, month: 6, day: 1 },
  ] as const,
}
const base = parseYM('2027-01')

describe('a goal’s needs by year', () => {
  test('once, every N years, and yearly through an end date (prorated by month)', () => {
    const once = goalNeeds(Goal.parse({ id: 'a', amount: 30_000, date: '2030-06' }), people, base, 2040)
    expect(once[3]).toBe(30_000)
    expect(once.reduce((s, x) => s + x, 0)).toBe(30_000)
    const car = goalNeeds(Goal.parse({ id: 'b', amount: 35_000, date: '2028-03', every: 4 }), people, base, 2040)
    expect([...car.keys()].filter((i) => car[i]! > 0).map((i) => 2027 + i)).toEqual([2028, 2032, 2036, 2040])
    const yearly = goalNeeds(
      Goal.parse({ id: 'c', amount: 12_000, date: '2029-07', end: '2031-06' }),
      people,
      base,
      2040,
    )
    expect(yearly[2]).toBe(6_000)
    expect(yearly[3]).toBe(12_000)
    expect(yearly[4]).toBe(6_000)
  })
  test('a date as an age', () => {
    const g = Goal.parse({ id: 'd', amount: 1_000, atAge: { person: 'person1', age: 45 } })
    const n = goalNeeds(g, people, base, 2040)
    expect(n[2035 - 2027]).toBe(1_000)
  })
})

const worker = (goals: unknown[], extra: Partial<EngineHouseholdInput['scenarios'][number]> = {}) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: { person1: { birthDate: '1987-05-10', sex: 'male', ss: { status: 'not_claiming' } } },
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        work: { person1: { salary: 120_000, realGrowth: 0, retireAt: '2052-06' } },
        accounts: [
          { id: 'cash', type: 'cash', balance: 20_000, rate: 0.03 },
          { id: 'fund', label: 'College fund', type: 'taxable', balance: 0, return: { mean: 0.05, sd: 0 } },
          { id: 'brokerage', type: 'taxable', balance: 50_000, return: { mean: 0.05, sd: 0 } },
        ],
        expenses: { items: [{ label: 'Living', annual: 60_000, start: '2027-01' }] },
        saving: { emergencyMonths: 3, retirementTarget: 0 },
        assumptions: {
          inflation: { mean: 0.025 },
          returns: { model: 'deterministic' },
          mortality: { mode: 'fixed', deathAge: { person1: 90 } },
        },
        goals,
        ...extra,
      },
    ],
  })

describe('funding while working [FR-GOAL-38, FR-BLD-4]', () => {
  const file = worker([
    {
      id: 'college',
      kind: 'college',
      name: 'College',
      amount: 25_000,
      date: '2035-09',
      end: '2039-05',
      funding: ['fund'],
    },
  ])
  const prep = prepare(file)
  const r = runDeterministic(prep, prep.people[0].age.fraMonth)
  const rows = r.rows!
  const at = (y: number) => rows.find((x) => x.year === y)!

  test('the waterfall saves toward the goal’s reserve, in its funding account', () => {
    const first = at(2027).goals![0]!
    expect(first.contributed).toBeGreaterThan(5_000)
    expect(first.reserve).toBeGreaterThan(first.contributed * 0.99)
    // The fund account holds it.
    expect(at(2027).endBalances[1]).toBeCloseTo(first.reserve, 0)
    // Saving stops once the needs have begun and the rest is covered.
    expect(at(2034).goals![0]!.reserve).toBeGreaterThan(at(2033).goals![0]!.reserve)
  })

  test('“what it takes” reaches the target: the reserve pays the needs when they fall due', () => {
    const due = rows.filter((x) => x.goals![0]!.need > 0)
    expect(due.map((x) => x.year)).toEqual([2035, 2036, 2037, 2038, 2039])
    expect(r.summary.goals!.fromReserve[0]).toBeGreaterThan(0.97)
    expect(r.summary.goals!.paidInFull[0]).toBe(1)
    expect(r.summary.goals!.mustHavesMet).toBe(true)
    // After the last need, nothing is left reserved.
    expect(at(2040).goals![0]!.reserve).toBeLessThan(1_000)
  })

  test('a fixed contribution saves that much a year (indexed), up to what the goal still needs', () => {
    const f = worker([
      {
        id: 'car',
        kind: 'vehicle',
        name: 'Car',
        amount: 40_000,
        date: '2031-06',
        funding: ['fund'],
        contribution: { plan: 'fixed', amount: 500, period: 'month' },
      },
    ])
    const p = prepare(f)
    const rr = runDeterministic(p, p.people[0].age.fraMonth).rows!
    expect(rr[0]!.goals![0]!.contributed).toBeCloseTo(6_000, 6)
    expect(rr[1]!.goals![0]!.contributed).toBeCloseTo(6_000 * 1.025, 6)
  })

  test('a retirement-dated goal is saved for while working and spent after [FR-GOAL-38]', () => {
    const f = worker([
      { id: 'reno', kind: 'home-project', name: 'Renovation', amount: 60_000, date: '2054-04', funding: ['fund'] },
    ])
    const p = prepare(f)
    const run = runDeterministic(p, p.people[0].age.fraMonth)
    const rr = run.rows!
    const saved = rr.filter((x) => x.year < 2052).reduce((t, x) => t + x.goals![0]!.contributed, 0)
    const y53 = rr.find((x) => x.year === 2053)!.goals![0]!
    expect(saved).toBeGreaterThan(20_000)
    // Retired in mid-2052: no more allocations [FR-GOAL-37].
    expect(y53.contributed).toBe(0)
    expect(run.summary.goals!.fromReserve[0]).toBeGreaterThan(0.95)
  })
})

const retiree = (goals: unknown[], cash = 400_000, settings: unknown = {}) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: {
        person1: {
          birthDate: '1955-03-10',
          sex: 'female',
          ss: { status: 'claiming', currentMonthly: 2_500, claimedDate: '2022-03' },
        },
      },
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        accounts: [
          { id: 'cash', type: 'cash', balance: cash, rate: 0.03 },
          { id: 'travel', label: 'Travel fund', type: 'cash', balance: 20_000, rate: 0.03 },
        ],
        expenses: { items: [{ label: 'Living', annual: 40_000, start: '2027-01' }] },
        assumptions: {
          inflation: { mean: 0.025 },
          returns: { model: 'deterministic' },
          mortality: { mode: 'fixed', deathAge: { person1: 90 } },
        },
        strategy: { withdrawal: 'conventional' },
        goals,
        goalSettings: settings,
      },
    ],
  })

describe('funding in retirement [FR-GOAL-37, FR-RET-9]', () => {
  test('a need without a fund is added to the year’s spending, paid by the withdrawal strategy', () => {
    const plain = prepare(retiree([]))
    const withGoal = prepare(retiree([{ id: 'roof', name: 'Roof', amount: 30_000, date: '2029-05' }]))
    const a = runDeterministic(plain, plain.baseYM).rows!.find((x) => x.year === 2029)!
    const b = runDeterministic(withGoal, withGoal.baseYM).rows!.find((x) => x.year === 2029)!
    expect(b.expenses - a.expenses).toBeCloseTo(30_000 * b.price, 4)
    expect(b.goals![0]!.skipped).toBe(false)
    expect(b.goals![0]!.need).toBeCloseTo(30_000 * b.price, 6)
    expect(b.goals![0]!.paid).toBeCloseTo(b.goals![0]!.need, 6)
    expect(b.withdrawals.reduce((s, w) => s + w, 0)).toBeGreaterThan(a.withdrawals.reduce((s, w) => s + w, 0))
  })

  test('its own fund pays first; the reserve is kept from ordinary withdrawals', () => {
    const p = prepare(
      retiree([
        {
          id: 'trip',
          name: 'Trip',
          amount: 15_000,
          date: '2030-06',
          funding: ['travel'],
          contribution: { plan: 'none' },
        },
      ]),
    )
    const run = runDeterministic(p, p.baseYM)
    const rows = run.rows!
    // The conventional order draws cash first, but not the reserved travel fund.
    expect(rows[0]!.withdrawals[1]).toBe(0)
    expect(rows[0]!.goals![0]!.reserve).toBeCloseTo(15_000 * 1.03, 0)
    const y = rows.find((x) => x.year === 2030)!
    expect(run.summary.goals!.fromReserve[0]).toBeCloseTo(1, 6)
    // The rest of the travel fund (beyond the trip) stays free for spending.
    expect(y.goals![0]!.reserve).toBe(0)
  })
})

describe('must-haves count toward success [FR-GOAL-10, FR-GOAL-39]', () => {
  const big = (importance: 'must' | 'nice') => ({
    id: 'g',
    name: 'Big',
    amount: 300_000,
    date: '2030-01',
    importance,
  })

  test('a must-have the path can’t pay fails it', () => {
    const p = prepare(retiree([big('must')], 100_000))
    const run = runDeterministic(p, p.baseYM)
    expect(run.summary.depletedYear).toBe(2030)
    expect(run.summary.goals!.paidInFull[0]).toBe(0)
    expect(run.summary.goals!.mustHavesMet).toBe(false)
  })

  test('a nice-to-have left unpaid is reported on its own; must-haves are still met', () => {
    const p = prepare(retiree([big('nice'), { id: 'm', name: 'Small', amount: 2_000, date: '2030-03' }], 100_000))
    const run = runDeterministic(p, p.baseYM)
    const o = run.summary.goals!
    expect(o.paidInFull[0]).toBe(0)
    // The shortfall is laid on the nice-to-have first.
    expect(o.paidInFull[1]).toBe(1)
    expect(o.mustHavesMet).toBe(true)
  })

  test('as an option, nice-to-haves are skipped while savings are below a threshold [D: OQ-BLD-31]', () => {
    const goals = [{ id: 'n', name: 'Cruise', amount: 20_000, date: '2031-01', importance: 'nice' }]
    const off = prepare(retiree(goals, 150_000))
    const on = prepare(retiree(goals, 150_000, { skipNiceBelow: 500_000 }))
    const a = runDeterministic(off, off.baseYM).summary.goals!
    const b = runDeterministic(on, on.baseYM)
    expect(a.skipped[0]).toBe(0)
    expect(b.summary.goals!.skipped[0]).toBe(1)
    expect(b.summary.goals!.paidInFull[0]).toBe(0)
    expect(b.rows!.find((x) => x.year === 2031)!.goals![0]!.skipped).toBe(true)
  })
})
