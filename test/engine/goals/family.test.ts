import { describe, expect, test } from 'bun:test'
import { levelPayment } from '@/engine/building/loans.ts'
import { parseYM } from '@/engine/core/dates.ts'
import { childNeeds, giftFlags, vehicleLoans } from '@/engine/goals/kinds/family.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { giftRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold, Goal } from '@/schema/model.ts'

// P9.7 [FR-GOAL-8, FR-GOAL-9, FR-GOAL-13 to FR-GOAL-16, D: OQ-BLD-16, D: OQ-BLD-24]: a new child adds a dependent,
// childcare and the child tax credit in its year; vehicles with loans; career breaks; gifts to adult children.

const family = (goals: unknown[]) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: {
        person1: { birthDate: '1994-04-10', sex: 'female', ss: { status: 'not_claiming' } },
        person2: { birthDate: '1993-09-02', sex: 'male', ss: { status: 'not_claiming' } },
      },
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        work: {
          person1: { salary: 90_000, realGrowth: 0, retireAt: '2060-06' },
          person2: { salary: 70_000, realGrowth: 0, retireAt: '2060-06' },
        },
        accounts: [
          { id: 'cash', type: 'cash', balance: 30_000 },
          { id: 'brokerage', type: 'taxable', balance: 40_000 },
        ],
        expenses: { items: [{ label: 'Living', annual: 70_000, start: '2027-01' }] },
        assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } },
        goals,
      },
    ],
  })

const baby = {
  id: 'baby',
  kind: 'new-child',
  name: 'Baby',
  amount: 8_000,
  date: '2028-07',
  newChild: { name: 'Robin', infant: 15_000, preschool: 12_000, afterSchool: 5_000, childcareEndAge: 13, other: 6_000 },
}

describe('a new child [FR-GOAL-9, FR-GOAL-13]', () => {
  const without = prepare(family([]))
  const withBaby = prepare(family([baby]))
  const a = runDeterministic(without, without.people[0].age.fraMonth).rows!
  const b = runDeterministic(withBaby, withBaby.people[0].age.fraMonth).rows!
  const at = (rows: typeof a, y: number) => rows.find((r) => r.year === y)!

  test('adds a dependent born in the goal’s month', () => {
    expect(without.dependents).toHaveLength(0)
    expect(withBaby.dependents).toEqual([{ name: 'Robin', birthYear: 2028, qualifying: true, endAge: 18 }])
  })

  test('the birth cost and childcare are needs from the birth month', () => {
    const n = childNeeds(Goal.parse(baby), parseYM('2027-01'), 2050)
    // Six months of infant care and other costs in 2028 (July to December).
    expect(n[1]).toBeCloseTo((6 * (15_000 + 6_000)) / 12, 6)
    // Age 3 from July 2031: half a year of infant care, half of preschool.
    expect(n[4]).toBeCloseTo((6 * 15_000 + 6 * 12_000) / 12 + 6_000, 6)
    // Childcare ends at 13 (July 2041); other costs run to 18 (June 2046).
    expect(n[2046 - 2027]).toBeCloseTo((6 * 6_000) / 12, 6)
    expect(n[2047 - 2027]).toBe(0)
    const y = at(b, 2028).goals![0]!
    expect(y.need).toBeCloseTo((8_000 + (6 * 21_000) / 12) * at(b, 2028).price, 4)
  })

  test('the child tax credit applies from the birth year', () => {
    expect(at(b, 2027).federalTax).toBeCloseTo(at(a, 2027).federalTax, 6)
    // The credit is up to $2,200 per child (P.L. 119-21) and the household's tax is well above it.
    expect(at(a, 2028).federalTax - at(b, 2028).federalTax).toBeGreaterThan(2_000)
  })
})

describe('vehicles [FR-GOAL-8, D: OQ-BLD-16]', () => {
  const car = {
    id: 'car',
    kind: 'vehicle',
    name: 'Car',
    amount: 40_000,
    date: '2028-03',
    every: 8,
    end: '2045-12',
    vehicle: { loanShare: 0.5, rate: 0.06, termMonths: 60, propertyTax: 500 },
  }

  test('each purchase’s loan joins the debts; the goal needs the rest', () => {
    const f = family([car])
    const loans = vehicleLoans(f.scenarios[0]!, parseYM('2027-01'))
    expect(loans.map((l) => l.asOf)).toEqual(['2028-03', '2036-03', '2044-03'])
    const first = loans[0]!
    expect(first.balance).toBeCloseTo(20_000 * 1.025, 6)
    expect(first.payment).toBeCloseTo(levelPayment(first.balance, 0.06, 60), 9)
    const p = prepare(f)
    const rows = runDeterministic(p, p.people[0].age.fraMonth).rows!
    const y28 = rows.find((r) => r.year === 2028)!
    expect(y28.goals![0]!.need).toBeCloseTo(20_000 * y28.price, 4)
    // The loan isn't owed before its month, and is paid from then on (nine payments in 2028).
    expect(rows.find((r) => r.year === 2027)!.debtBalance).toBe(0)
    expect(y28.debtPayments).toBeCloseTo(first.payment * 9, 4)
  })

  test('its personal property tax is paid where the state levies it (none in Texas)', () => {
    const p = prepare(family([car]))
    expect(p.personalPropertyTaxes.map((t) => t.label)).toEqual(['Car property tax'])
  })
})

describe('a career break [FR-GOAL-14]', () => {
  test('stops one adult’s pay between its dates; the earnings record reflects the gap', () => {
    const p = prepare(
      family([
        {
          id: 'brk',
          kind: 'career-break',
          name: 'Leave',
          date: '2030-01',
          end: '2031-12',
          careerBreak: { person: 'person2', cut: 1 },
        },
      ]),
    )
    const e = p.people[1].earnings
    expect(e.find((r) => r.year === 2029)!.wages).toBeGreaterThan(70_000)
    expect(e.find((r) => r.year === 2030)).toBeUndefined()
    expect(e.find((r) => r.year === 2032)!.wages).toBeGreaterThan(70_000)
    // Person 1 is untouched.
    expect(p.people[0].earnings.find((r) => r.year === 2030)!.wages).toBeGreaterThan(90_000)
  })

  test('a partial cut', () => {
    const p = prepare(
      family([
        {
          id: 'pt',
          kind: 'career-break',
          name: 'Part time',
          date: '2030-01',
          end: '2030-12',
          careerBreak: { cut: 0.4 },
        },
      ]),
    )
    const w = (y: number) => p.people[0].earnings.find((r) => r.year === y)!.wages
    expect(w(2030) / w(2029)).toBeCloseTo(0.6 * 1.025 * (1 + 0), 2)
  })
})

describe('gifts to adult children [FR-GOAL-15, D: OQ-BLD-24]', () => {
  test('the annual exclusion: IRC 2503(b), $19,000 for 2025 and 2026 (Rev. Procs. 2024-40, 2025-32)', () => {
    expect(giftRules.annualExclusion(2025)).toBe(19_000)
    expect(giftRules.annualExclusion(2026)).toBe(19_000)
    // Projected years are rounded down to $1,000.
    expect(giftRules.annualExclusion(2030, 1.1)).toBe(20_000)
  })

  test('a year’s gifts to one child above the exclusion are flagged (doubled for a married couple)', () => {
    const g = Goal.parse({
      id: 'help',
      kind: 'adult-children',
      gifts: [
        { child: 'Ava', date: '2026-05', amount: 30_000 },
        { child: 'Ava', date: '2026-11', amount: 10_000 },
        { child: 'Ben', date: '2026-06', amount: 30_000 },
      ],
    })
    expect(giftFlags(g, true, 2026, 0.025)).toEqual([{ child: 'Ava', year: 2026, total: 40_000, exclusion: 38_000 }])
    expect(giftFlags(g, false, 2026, 0.025).map((f) => f.child)).toEqual(['Ava', 'Ben'])
  })
})
