import { describe, expect, test } from 'bun:test'
import { parseYM } from '@/engine/core/dates.ts'
import { projectLoans, repairFunding, repairNeeds } from '@/engine/goals/kinds/home.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold, Goal, Scenario } from '@/schema/model.ts'

// P9.8 [FR-GOAL-17, FR-GOAL-18, FR-GOAL-31, D: OQ-BLD-25]: a repair reserve spends on each component's due years
// through retirement; home projects with a home equity loan and an added value.

const components = [
  { name: 'Roof', cost: 18_000, life: 25, lastReplaced: 2015 },
  { name: 'HVAC', cost: 12_000, life: 15, lastReplaced: 2020 },
  { name: 'Water heater', cost: 2_000, life: 12, lastReplaced: 2022 },
  { name: 'Appliances', cost: 6_000, life: 12, lastReplaced: 2019 },
]

const owner = (goals: unknown[], sale?: string) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: {
        person1: { birthDate: '1972-04-10', sex: 'female', ss: { status: 'not_claiming' } },
      },
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        work: { person1: { salary: 110_000, realGrowth: 0, retireAt: '2037-06' } },
        accounts: [
          { id: 'cash', type: 'cash', balance: 30_000 },
          { id: 'repairs', label: 'Repair fund', type: 'cash', balance: 5_000, rate: 0.03 },
          { id: 'brokerage', type: 'taxable', balance: 600_000 },
        ],
        home: {
          value: 450_000,
          basis: 300_000,
          appreciation: { mean: 0.03, sd: 0 },
          ...(sale ? { sale: { mode: 'planned', date: sale } } : {}),
        },
        expenses: { items: [{ label: 'Living', annual: 60_000, start: '2027-01' }] },
        assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed', deathAge: { person1: 92 } } },
        goals,
      },
    ],
  })

const reserve = { id: 'res', kind: 'repair-reserve', name: 'Repairs', funding: ['repairs'], repairs: components }

describe('the repair reserve [FR-GOAL-18]', () => {
  test('each component falls due every life after it was last replaced', () => {
    const s = owner([reserve]).scenarios[0]!
    const n = repairNeeds(Goal.parse(reserve), s, parseYM('2027-01'), 2060)
    const due = (y: number) => n[y - 2027]
    expect(due(2031)).toBe(6_000) // appliances, 2019 + 12
    expect(due(2034)).toBe(2_000) // water heater, 2022 + 12
    expect(due(2035)).toBe(12_000) // HVAC, 2020 + 15
    expect(due(2040)).toBe(18_000) // roof, 2015 + 25
    expect(due(2043)).toBe(6_000)
    expect(due(2046)).toBe(2_000)
    expect(due(2050)).toBe(12_000)
    expect(due(2055)).toBe(6_000)
    expect(n.reduce((t, x) => t + x, 0)).toBe(6_000 * 3 + 2_000 * 3 + 12_000 * 2 + 18_000)
    expect(repairFunding(Goal.parse(reserve))).toBeCloseTo(18_000 / 25 + 12_000 / 15 + 2_000 / 12 + 6_000 / 12, 9)
  })

  test('it spends in each due year through retirement, paid from the reserve first', () => {
    const p = prepare(owner([reserve]))
    const rows = runDeterministic(p, p.people[0].age.fraMonth).rows!
    // She lives through age 92 (to April 2065), when the roof and HVAC fall due again.
    const due = [2031, 2034, 2035, 2040, 2043, 2046, 2050, 2055, 2058, 2065]
    const spent = rows.filter((r) => r.goals![0]!.need > 0).map((r) => r.year)
    expect(spent).toEqual(due)
    // Retirement begins in mid-2037; the reserve keeps paying after it, and every need is met.
    for (const y of due) {
      const g = rows.find((r) => r.year === y)!.goals![0]!
      expect(g.paid).toBeCloseTo(g.need, 6)
    }
    // Funded steadily while working: each component's cost over its life (indexed).
    expect(rows[0]!.goals![0]!.contributed).toBeCloseTo(repairFunding(Goal.parse(reserve)), 6)
    expect(rows.find((r) => r.year === 2040)!.goals![0]!.contributed).toBe(0)
    expect(runDeterministic(p, p.people[0].age.fraMonth).summary.goals!.paidInFull[0]).toBe(1)
  })

  test('it stops at the home’s planned sale', () => {
    const s = owner([reserve], '2045-06').scenarios[0]!
    const n = repairNeeds(Goal.parse(reserve), s, parseYM('2027-01'), 2060)
    expect(n[2043 - 2027]).toBe(6_000)
    expect(n.slice(2045 - 2027).every((x) => x === 0)).toBe(true)
  })
})

describe('home projects [FR-GOAL-17, FR-GOAL-31, D: OQ-BLD-25]', () => {
  const kitchen = {
    id: 'kit',
    kind: 'home-project',
    name: 'Kitchen',
    amount: 60_000,
    date: '2029-04',
    homeProject: { loanShare: 0.5, rate: 0.08, termMonths: 120, valueIncrease: 0.6 },
  }

  test('a home equity loan pays part and joins the debts; the goal needs the rest', () => {
    const s = Scenario.parse({ id: 's', name: 'S', goals: [kitchen] })
    const [loan] = projectLoans(s, parseYM('2027-01'))
    expect(loan!.kind).toBe('heloc')
    expect(loan!.asOf).toBe('2029-04')
    expect(loan!.balance).toBeCloseTo(30_000 * 1.025 ** 2, 6)
    const p = prepare(owner([kitchen]))
    const rows = runDeterministic(p, p.people[0].age.fraMonth).rows!
    const y = rows.find((r) => r.year === 2029)!
    expect(y.goals![0]!.need).toBeCloseTo(30_000 * y.price, 4)
    expect(y.debtBalance!).toBeGreaterThan(25_000)
  })

  test('its share of the cost is added to the home’s value', () => {
    const plain = prepare(owner([{ ...kitchen, homeProject: { ...kitchen.homeProject, valueIncrease: 0 } }]))
    const added = prepare(owner([kitchen]))
    const eq = (p: typeof plain) =>
      runDeterministic(p, p.people[0].age.fraMonth).rows!.find((r) => r.year === 2029)!.homeEquity!
    // 60% of the cost, grown by inflation to 2029, then a year's appreciation, less selling costs (7%).
    expect(eq(added) - eq(plain)).toBeCloseTo(36_000 * 1.025 ** 2 * 1.03 * 0.93, 2)
  })
})
