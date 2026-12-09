import { describe, expect, test } from 'bun:test'
import { projectWages } from '@/engine/building/wages.ts'
import { ym } from '@/engine/core/dates.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { EngineHousehold, Work } from '@/schema/model.ts'

// FR-BLD-1, FR-SS-2, D: OQ-BLD-19: wages with growth, dated changes, gaps and bonuses, through the retirement month,
// extending the earnings record.

const base = ym(2027, 1)
const work = (o: object) => Work.parse(o)

describe('wages', () => {
  test('pay grows by the nominal growth rate, month by month', () => {
    const w = projectWages(work({ salary: 120_000 }), base, 2029, 0.04)
    expect(w[0]!.wages).toBeCloseTo(
      Array.from({ length: 12 }, (_, k) => 10_000 * 1.04 ** (k / 12)).reduce((s, v) => s + v, 0),
      6,
    )
    expect(w[2]!.wages / w[1]!.wages).toBeCloseTo(1.04, 9)
  })

  test('a raise, a gap (parental leave) and a new job, from their months', () => {
    const w = projectWages(
      work({
        salary: 120_000,
        changes: [
          { date: '2027-04', raise: 0.1 },
          { date: '2027-07', salary: 0, note: 'parental leave' },
          { date: '2027-10', salary: 150_000 },
        ],
      }),
      base,
      2027,
      0,
    )
    expect(w[0]!.wages).toBeCloseTo(3 * 10_000 + 3 * 11_000 + 0 + 3 * 12_500, 6)
  })

  test('bonuses once or yearly until an end; wages stop at the retirement month', () => {
    const w = projectWages(
      work({
        salary: 60_000,
        retireAt: '2029-07',
        bonuses: [
          { amount: 5_000, date: '2027-12', yearly: true, until: '2028-12' },
          { amount: 1_000, date: '2028-03' },
        ],
      }),
      base,
      2030,
      0,
    )
    expect(w.map((x) => x.wages)).toEqual([65_000, 66_000, 30_000, 0])
  })
})

describe('the plan’s earnings record', () => {
  test('projected wages replace the household’s rows and extend the earnings record', () => {
    const file = EngineHousehold.parse({
      schemaVersion: 4,
      household: {
        baseDate: '2027-01',
        people: {
          person1: {
            birthDate: '1995-03-10',
            sex: 'female',
            ss: { status: 'not_claiming' },
            earningsRecord: [{ year: 2025, amount: 70_000 }],
            earnings: [{ year: 2027, wages: 1, selfEmployment: 2_000 }],
          },
        },
      },
      scenarios: [{ id: 'a', name: 'A', work: { person1: { salary: 80_000, retireAt: '2060-01', realGrowth: 0 } } }],
    })
    const p = prepare(file).people[0]
    const e2027 = p.earnings.find((r) => r.year === 2027)!
    expect(e2027.selfEmployment).toBe(2_000)
    expect(e2027.wages).toBeGreaterThan(80_000)
    expect(p.earnings.find((r) => r.year === 2059)!.wages).toBeGreaterThan(e2027.wages)
    expect(p.earnings.find((r) => r.year === 2060)).toBeUndefined()
    expect(p.retireYM).toBe(ym(2060, 1))
  })
})
