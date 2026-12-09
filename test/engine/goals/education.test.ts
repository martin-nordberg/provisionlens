import { describe, expect, test } from 'bun:test'
import { netWorthOf } from '@/engine/building/outputs.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold, type EngineHouseholdInput } from '@/schema/model.ts'

// P9.11 [FR-GOAL-27, FR-GOAL-28, FR-GOAL-29, D: OQ-BLD-30]: child-owned accounts show in net worth but not in the money
// available for goals; adult education with a pay cut and a raise; trips and sabbaticals.

const household = (goals: unknown[], over: Partial<EngineHouseholdInput['scenarios'][number]> = {}) =>
  EngineHousehold.parse({
    schemaVersion: 4,
    household: {
      baseDate: '2027-01',
      state: 'TX',
      people: { person1: { birthDate: '1985-04-10', sex: 'female', ss: { status: 'not_claiming' } } },
      dependents: [{ name: 'Ava', birthDate: '2014-03-01' }],
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        work: { person1: { salary: 100_000, realGrowth: 0, retireAt: '2050-06' } },
        accounts: [
          { id: 'cash', type: 'cash', balance: 30_000 },
          { id: 'brokerage', type: 'taxable', balance: 50_000, return: { mean: 0.05, sd: 0 } },
        ],
        expenses: { items: [{ label: 'Living', annual: 60_000, start: '2027-01' }] },
        assumptions: { returns: { model: 'deterministic' }, mortality: { mode: 'fixed' } },
        goals,
        ...over,
      },
    ],
  })

describe('a child’s own account [FR-GOAL-29, D: OQ-BLD-30]', () => {
  const custodial = {
    id: 'utma',
    kind: 'child-account',
    name: 'Ava’s UTMA',
    child: 'Ava',
    amount: 2_000,
    date: '2027-01',
    end: '2031-12',
    childAccount: { type: 'custodial', balance: 10_000, return: 0.05 },
  }
  const without = prepare(household([]))
  const withPot = prepare(household([custodial]))
  const a = runDeterministic(without, fraKey(without)).rows!
  const b = runDeterministic(withPot, fraKey(withPot)).rows!

  test('it counts in net worth', () => {
    const r = b[0]!
    // $10,000 grown 5%, plus $2,000 deposited mid-year.
    expect(r.childAccounts).toBeCloseTo(10_000 * 1.05 + 2_000 * Math.sqrt(1.05), 6)
    expect(netWorthOf(r)).toBeCloseTo(r.liquid + r.childAccounts!, 6)
  })

  test('but not in the money available for goals and retirement: it isn’t in liquid savings', () => {
    // The deposits come out of the household's money; the child's balance never comes back.
    const withoutDeposits = prepare(household([{ ...custodial, amount: 0 }]))
    const c = runDeterministic(withoutDeposits, fraKey(withoutDeposits)).rows!
    expect(c[0]!.liquid).toBeCloseTo(a[0]!.liquid, 6)
    expect(b[0]!.liquid).toBeLessThan(a[0]!.liquid - 1_900)
    expect(withPot.accounts.length).toBe(without.accounts.length)
    // Deposits stop after the end; the account keeps growing.
    const y31 = b.find((r) => r.year === 2031)!.childAccounts!
    const y32 = b.find((r) => r.year === 2032)!.childAccounts!
    expect(y32).toBeCloseTo(y31 * 1.05, 6)
  })
})

describe('adult education [FR-GOAL-27]', () => {
  test('costs over the period, a pay cut during it and a raise after', () => {
    const p = prepare(
      household([
        {
          id: 'mba',
          kind: 'adult-education',
          name: 'MBA',
          amount: 30_000,
          date: '2030-09',
          end: '2032-05',
          education: { person: 'person1', cut: 0.5, raiseAfter: 0.2 },
        },
      ]),
    )
    const w = (y: number) => p.people[0].earnings.find((r) => r.year === y)!.wages
    expect(w(2031) / w(2029)).toBeCloseTo(0.5 * 1.025 ** 2, 3)
    expect(w(2033) / w(2029)).toBeCloseTo(1.2 * 1.025 ** 4, 3)
    expect(p.goals[0]!.needs[2031 - 2027]).toBe(30_000)
  })
})

describe('trips and sabbaticals [FR-GOAL-28]', () => {
  test('a trip every five years; a sabbatical pairs a trip with a career break', () => {
    const p = prepare(
      household([
        { id: 'trip', kind: 'trip', name: 'Anniversary', amount: 8_000, date: '2028-06', every: 5, end: '2040-12' },
        {
          id: 'sab',
          kind: 'trip',
          name: 'Sabbatical',
          amount: 20_000,
          date: '2035-01',
          end: '2035-06',
          careerBreak: { person: 'person1', cut: 1 },
        },
      ]),
    )
    const n = p.goals[0]!.needs
    expect([...n.keys()].filter((i) => n[i]! > 0).map((i) => 2027 + i)).toEqual([2028, 2033, 2038])
    const w = (y: number) => p.people[0].earnings.find((r) => r.year === y)!.wages
    // Half a year's pay (the later months, grown a little more).
    expect(w(2035) / w(2034)).toBeCloseTo(0.5 * 1.025, 2)
  })
})
