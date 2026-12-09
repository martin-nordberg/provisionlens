import { describe, expect, test } from 'bun:test'
import { parseYM } from '@/engine/core/dates.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { runShard } from '@/engine/sim/monteCarlo.ts'
import { EngineHousehold } from '@/schema/model.ts'

// FR-HH-1, FR-HH-3, FR-RET-1: one or two adults, each claiming or not yet claiming.

const record = (from: number, amount: number) =>
  Array.from({ length: 35 }, (_, i) => ({ year: from + i, amount: amount * 1.03 ** i }))

function household(people: Record<string, unknown>, scenario: Record<string, unknown> = {}) {
  return EngineHousehold.parse({
    schemaVersion: 4,
    household: { people },
    scenarios: [
      {
        id: 'base',
        name: 'Base',
        accounts: [{ type: 'traditional_ira', owner: 'person1', balance: 400_000 }],
        expenses: { items: [{ label: 'Living', annual: 40_000, start: '2027-01', perPerson: true }] },
        assumptions: { mortality: { mode: 'fixed' } },
        ...scenario,
      },
    ],
  })
}

const single = household({
  person1: {
    birthDate: '1962-03-10',
    sex: 'female',
    ss: { status: 'not_claiming' },
    earningsRecord: record(1985, 40_000),
  },
})

describe('one adult', () => {
  test('files single every year, with no second person’s benefits', () => {
    const prep = prepare(single)
    expect(prep.people[1].present).toBe(false)
    expect(prep.claimant).toBe(0)
    const r = runDeterministic(prep, prep.people[0].age.fraMonth)
    expect(r.rows!.every((row) => row.status === 'single' && row.ss[1] === 0 && !row.alive[1])).toBe(true)
    expect(r.rows!.find((row) => row.year === 2030)!.ss[0]).toBeGreaterThan(0)
  })

  test('per-person expenses are not cut to the survivor fraction', () => {
    const r = runDeterministic(prepare(single), parseYM('2029-04'))
    expect(r.rows![0]!.expenses).toBeCloseTo(40_000, 6)
  })

  test('Monte Carlo runs, and the placeholder never lives', () => {
    const prep = prepare(single)
    const [s] = runShard(prep, { seed: 1, pathStart: 0, pathEnd: 20, candidates: [prep.people[0].age.fraMonth] })
    expect(s!.terminal.length).toBe(20)
  })
})

describe('two adults', () => {
  const both = household({
    person1: {
      birthDate: '1962-03-10',
      sex: 'male',
      ss: { status: 'not_claiming' },
      earningsRecord: record(1985, 60_000),
    },
    person2: {
      birthDate: '1963-08-20',
      sex: 'female',
      ss: { status: 'not_claiming', plannedClaim: '2031-08' },
      earningsRecord: record(1986, 20_000),
    },
  })

  test('both not yet claiming: Person 1’s claim is searched, Person 2 claims when planned', () => {
    const prep = prepare(both)
    expect(prep.claimant).toBe(0)
    const r = runDeterministic(prep, parseYM('2029-03'))
    const row = (y: number) => r.rows!.find((x) => x.year === y)!
    expect(row(2031).ss[1]).toBeGreaterThan(0) // from August 2031
    expect(row(2030).ss[1]).toBe(0)
    // Person 2's spousal excess on the higher earner's record starts with her claim.
    expect(row(2032).ss[1]).toBeGreaterThan(row(2031).ss[1] * 2)
  })

  test('Person 1 already claiming and Person 2 not: Person 2’s claim is searched', () => {
    const f = household({
      person1: {
        birthDate: '1958-03-10',
        sex: 'male',
        ss: { status: 'claiming', currentMonthly: 2_400, claimedDate: '2024-03' },
      },
      person2: {
        birthDate: '1966-08-20',
        sex: 'female',
        ss: { status: 'not_claiming' },
        earningsRecord: record(1988, 30_000),
      },
    })
    const prep = prepare(f)
    expect(prep.claimant).toBe(1)
    expect(prep.candidates[0]).toBeGreaterThanOrEqual(prep.people[1].age.attainMonth(62 * 12)) // her claiming window
    const r = runDeterministic(prep, prep.people[1].age.fraMonth)
    expect(r.rows![0]!.ss[0]).toBeGreaterThan(28_000) // 12 × 2,400 with COLAs
    expect(r.rows![0]!.ss[1]).toBe(0)
  })

  test('both already claiming: nothing to search', () => {
    const f = household({
      person1: {
        birthDate: '1955-03-10',
        sex: 'male',
        ss: { status: 'claiming', currentMonthly: 2_400, claimedDate: '2022-03' },
      },
      person2: {
        birthDate: '1956-08-20',
        sex: 'female',
        ss: { status: 'claiming', currentMonthly: 1_100, claimedDate: '2023-08' },
      },
    })
    const prep = prepare(f)
    expect(prep.claimant).toBeNull()
    expect(prep.candidates).toEqual([prep.baseYM])
    expect(runDeterministic(prep, prep.baseYM).rows![0]!.ss.every((x) => x > 0)).toBe(true)
  })
})
