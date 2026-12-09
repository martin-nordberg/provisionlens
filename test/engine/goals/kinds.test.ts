import { describe, expect, test } from 'bun:test'
import { parseYM } from '@/engine/core/dates.ts'
import { goalNeeds, resolveKind } from '@/engine/goals/model.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { collegeRules, education529Rules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold, Goal } from '@/schema/model.ts'

// P9.4 [FR-GOAL-2, FR-GOAL-3, FR-GOAL-12, D: OQ-BLD-4 to OQ-BLD-6, D: OQ-BLD-17, D: OQ-BLD-23]: emergency fund, college
// and K–12 tuition goals, with college presets and 529 rules from rule data.

describe('rule data', () => {
  test('college presets: College Board, Trends in College Pricing 2025, Table CP-1 (2025-26)', () => {
    // https://research.collegeboard.org/trends/college-pricing/highlights: public four-year in-state tuition and fees
    // $11,950; private nonprofit four-year $45,000. Room and board are added for the cost of attendance.
    expect(collegeRules.tableYear).toBe(2025)
    expect(collegeRules.cost('public-in-state')).toBe(11_950 + 13_310)
    expect(collegeRules.cost('private')).toBe(45_000 + 15_690)
    expect(collegeRules.cost('public-out-of-state')).toBeGreaterThan(collegeRules.cost('public-in-state'))
  })

  test('the K–12 529 cap: IRC 529(e)(3)(A), $10,000 a year; $20,000 after 2025 (Pub. L. 119-21)', () => {
    expect(education529Rules.k12Cap(2025)).toBe(10_000)
    expect(education529Rules.k12Cap(2026)).toBe(20_000)
    expect(education529Rules.k12Cap(2040)).toBe(20_000)
  })
})

const people = {
  birth: [
    { year: 1985, month: 4 },
    { year: 1986, month: 9 },
  ] as const,
  dependents: [{ name: 'Ava', year: 2015, month: 3 }],
  meanInflation: 0.025,
}
const base = parseYM('2027-01')

describe('college and K–12 needs', () => {
  test('college: four years from the August the child turns 18, the preset grown to the base date, share and aid', () => {
    const g = Goal.parse({
      id: 'c',
      kind: 'college',
      name: 'Ava college',
      child: 'Ava',
      college: { preset: 'public-in-state', share: 0.5, aid: 2_000 },
    })
    const r = resolveKind(g, people, base)
    expect(r.date).toBe('2033-08')
    expect(r.end).toBe('2036-08')
    expect(r.index).toBe('college')
    const grown = collegeRules.cost('public-in-state') * (1.025 * 1.02) ** 2
    expect(r.amount).toBeCloseTo(grown * 0.5 - 2_000, 6)
    const needs = goalNeeds(r, people, base, 2045)
    expect([...needs.keys()].filter((i) => needs[i]! > 0).map((i) => 2027 + i)).toEqual([2033, 2034, 2035, 2036])
  })

  test('a custom cost uses the goal’s own amount', () => {
    const r = resolveKind(
      Goal.parse({ id: 'c', kind: 'college', amount: 30_000, child: 'Ava', college: { preset: 'custom', years: 2 } }),
      people,
      base,
    )
    expect(r.amount).toBe(30_000)
    expect(r.end).toBe('2034-08')
  })

  test('K–12: each school year from the first grade (kindergarten at 5) through the last', () => {
    const r = resolveKind(
      Goal.parse({ id: 'k', kind: 'k12', amount: 12_000, child: 'Ava', k12: { startGrade: 6, endGrade: 8 } }),
      people,
      base,
    )
    // Ava (born 2015) starts kindergarten in August 2020, so 6th grade in August 2026: before the plan starts.
    expect(r.date).toBe('2026-08')
    const needs = goalNeeds(r, people, base, 2040)
    expect([...needs.keys()].filter((i) => needs[i]! > 0).map((i) => 2027 + i)).toEqual([2027, 2028])
  })
})

const family = (goals: unknown[], fundType: 'education_529' | 'cash', extra: Record<string, unknown> = {}) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'SC',
      people: {
        person1: { birthDate: '1985-04-10', sex: 'female', ss: { status: 'not_claiming' } },
        person2: { birthDate: '1986-09-02', sex: 'male', ss: { status: 'not_claiming' } },
      },
      dependents: [{ name: 'Ava', birthDate: '2018-03-01' }],
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        work: { person1: { salary: 140_000, realGrowth: 0, retireAt: '2050-06' } },
        accounts: [
          { id: 'cash', type: 'cash', balance: 30_000 },
          {
            id: 'edu',
            type: fundType,
            balance: 40_000,
            ...(fundType === 'cash' ? { rate: 0 } : { return: { mean: 0, sd: 0 } }),
          },
          { id: 'brokerage', type: 'taxable', balance: 50_000 },
        ],
        expenses: {
          items: [{ label: 'Living', annual: 50_000, start: '2027-01' }],
          discretionary: [{ label: 'Travel', annual: 12_000, start: '2027-01' }],
        },
        saving: { emergencyMonths: 3, retirementTarget: 0 },
        assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } },
        goals,
        ...extra,
      },
    ],
  })

describe('529 plans', () => {
  test('K–12 tuition from a 529: the reserve pays up to the yearly cap; the rest is spending [FR-GOAL-12]', () => {
    const f = family(
      [
        {
          id: 'k',
          kind: 'k12',
          name: 'School',
          amount: 25_000,
          child: 'Ava',
          k12: { startGrade: 3, endGrade: 4 },
          funding: ['edu'],
          contribution: { plan: 'none' },
        },
      ],
      'education_529',
    )
    const p = prepare(f)
    const rows = runDeterministic(p, p.people[0].age.fraMonth).rows!
    // Ava starts 3rd grade in August 2026, so 2027 and 2028 fall in the plan; 2027's cap is $20,000.
    const y = rows.find((r) => r.year === 2027)!
    expect(y.goals![0]!.need).toBeCloseTo(25_000, 6)
    expect(y.endBalances[1]).toBeCloseTo(40_000 - 20_000, 6)
  })

  test('the withdrawal strategy never draws a 529', () => {
    const f = family([], 'education_529')
    const p = prepare(f)
    expect(p.accounts[1]!.goalOnly).toBe(true)
    const rows = runDeterministic(p, p.people[0].age.fraMonth).rows!
    expect(rows.every((r) => r.withdrawals[1] === 0)).toBe(true)
  })

  test('SC deducts 529 contributions in full (S.C. Code 12-6-1140(11))', () => {
    const goal = {
      id: 'c',
      kind: 'college',
      name: 'College',
      child: 'Ava',
      college: { preset: 'public-in-state' },
      funding: ['edu'],
      contribution: { plan: 'fixed', amount: 1_000, period: 'month' },
    }
    const a = prepare(family([goal], 'education_529'))
    const b = prepare(family([goal], 'cash'))
    const ra = runDeterministic(a, a.people[0].age.fraMonth).rows![0]!
    const rb = runDeterministic(b, b.people[0].age.fraMonth).rows![0]!
    expect(ra.goals![0]!.contributed).toBeCloseTo(12_000, 6)
    expect(rb.goals![0]!.contributed).toBeCloseTo(12_000, 6)
    // At SC's 5.21% top rate (Act 110), the deduction saves about $625.
    expect(rb.stateTax - ra.stateTax).toBeCloseTo(12_000 * 0.0521, 0)
  })
})

describe('the emergency fund goal [FR-GOAL-2, D: OQ-BLD-17]', () => {
  const cashAfter = (goal: unknown) => {
    const p = prepare(
      family([goal], 'cash', {
        accounts: [
          { id: 'cash', type: 'cash', balance: 0, rate: 0 },
          { id: 'brokerage', type: 'taxable', balance: 0 },
        ],
      }),
    )
    return runDeterministic(p, p.people[0].age.fraMonth).rows![0]!.endBalances[0]!
  }

  test('months of essential spending: needs and healthcare, not wants', () => {
    const cash = cashAfter({
      id: 'e',
      kind: 'emergency-fund',
      name: 'Emergency',
      funding: ['cash'],
      emergency: { months: 4 },
    })
    // Essential spending is the $50,000 of needs (no housing or healthcare here): four months is $16,667.
    expect(cash).toBeCloseTo((50_000 / 12) * 4, 0)
  })

  test('or a fixed amount', () => {
    const cash = cashAfter({
      id: 'e',
      kind: 'emergency-fund',
      name: 'Emergency',
      amount: 25_000,
      funding: ['cash'],
      emergency: { basis: 'fixed' },
    })
    expect(cash).toBeCloseTo(25_000, 0)
  })
})
