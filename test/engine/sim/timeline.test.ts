import { describe, expect, test } from 'bun:test'
import { amortize } from '@/engine/building/loans.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { limitRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold } from '@/schema/model.ts'

// FR-BLD-3, D: OQ-BLD-1, FR-BLD-2, FR-GOAL-5, FR-GOAL-6: one timeline from the base date to the end of life — the
// working years with wages, saving from pay and debt payments, then ssmodel's retirement logic on the same balances.

const young = EngineHousehold.parse({
  schemaVersion: 4,
  household: {
    baseDate: '2027-01',
    people: {
      person1: {
        birthDate: '1997-04-15',
        sex: 'female',
        ss: { status: 'not_claiming' },
        earningsRecord: [
          { year: 2023, amount: 60_000 },
          { year: 2024, amount: 70_000 },
          { year: 2025, amount: 80_000 },
        ],
      },
    },
  },
  scenarios: [
    {
      id: 'base',
      name: 'Base',
      work: {
        person1: {
          salary: 90_000,
          realGrowth: 0.01,
          retireAt: '2062-05',
          contributions: [
            { account: 'k401', percent: 0.1, match: [{ rate: 1, upTo: 0.04 }] },
            { account: 'roth', amount: 7_000 },
          ],
        },
      },
      accounts: [
        { id: 'k401', type: 'traditional_401k', owner: 'person1', balance: 20_000, currentEmployer: true },
        { id: 'roth', type: 'roth_ira', owner: 'person1', balance: 10_000 },
        { type: 'cash', balance: 10_000 },
      ],
      debts: [
        { label: 'Student loan', kind: 'federal-student', balance: 30_000, asOf: '2026-12', rate: 0.05, payment: 320 },
      ],
      expenses: { items: [{ label: 'Living', annual: 45_000, start: '2027-01' }] },
      assumptions: { mortality: { mode: 'fixed', deathAge: { person1: 90 } } },
    },
  ],
})

describe('one timeline', () => {
  const prep = prepare(young)
  const rows = runDeterministic(prep, prep.people[0].age.fraMonth).rows!
  const at = (y: number) => rows.find((r) => r.year === y)!

  test('runs from the base date through the end of life', () => {
    expect(rows[0]!.year).toBe(2027)
    // A fixed death age of 90 lives through age 90: the last month is the one before her 91st birthday, in 2088.
    expect(rows.at(-1)!.year).toBe(2088)
  })

  test('the working years: wages until the retirement month, saving from pay, the match', () => {
    const y = at(2027)
    expect(y.earnings).toBeGreaterThan(90_000)
    // 10% to the 401(k) and $7,000 to the Roth IRA from her own pay; 4% matched.
    expect(y.contributions).toBeCloseTo(0.1 * y.earnings + 7_000, 6)
    expect(y.employerContributions).toBeCloseTo(0.04 * y.earnings, 6)
    expect(at(2062).earnings).toBeLessThan(at(2061).earnings / 2) // four months of pay
    expect(at(2063).earnings).toBe(0)
    expect(at(2063).contributions).toBeUndefined()
    // The 401(k) grows from saving and returns through the working years.
    expect(at(2061).endBalances[0]!).toBeGreaterThan((20 * at(2027).endBalances[0]!) / 10)
  })

  test('the student loan is paid on its schedule, its interest deducted', () => {
    const table = amortize({ balance: 30_000, annualRate: 0.05, payment: 320 }, 400)
    const payoffYear = 2027 + Math.floor((table.length - 1) / 12)
    expect(at(2027).debtPayments).toBeCloseTo(12 * 320, 6)
    expect(at(payoffYear).debtBalance).toBe(0)
    expect(at(payoffYear - 1).debtBalance!).toBeGreaterThan(0)
  })

  test('then retirement: Social Security from the planned claim, RMDs later, on the same balances', () => {
    expect(at(2063).ss[0]).toBe(0)
    expect(at(2065).ss[0]).toBeGreaterThan(0) // full retirement age, 67, in April 2064
    expect(at(2072).rmd).toBeGreaterThan(0) // RMDs from 75 for those born in 1960 or later
  })

  test('deferrals respect the year’s limit at higher pay', () => {
    const rich = structuredClone(young)
    rich.scenarios[0]!.work.person1.salary = 400_000
    rich.scenarios[0]!.work.person1.contributions[0]!.percent = 0.2
    const p = prepare(rich)
    const r = runDeterministic(p, p.people[0].age.fraMonth).rows!
    // At this income the Roth IRA contribution phases out to nothing, so the contributions are the 401(k) deferral:
    // 20% of $400,000 is capped at the projected 2027 limit.
    const limit = limitRules.params(2027, 1.025).value.deferral
    expect(r[0]!.contributions!).toBeCloseTo(limit, 6)
  })
})

describe('a mortgage with extra principal runs on its own schedule [FR-GOAL-6]', () => {
  test('housing pays the scheduled payment plus extra, and the loan ends sooner', () => {
    const withHome = (extraMonthly: number) => {
      const f = structuredClone(young)
      f.scenarios[0]!.home = {
        value: 400_000,
        mortgage: {
          balance: 300_000,
          asOf: '2026-12',
          rate: 0.06,
          payment: 1_798.65,
          ...(extraMonthly ? { extraMonthly } : {}),
        },
      } as never
      const p = prepare(EngineHousehold.parse(f))
      return runDeterministic(p, p.people[0].age.fraMonth).rows!
    }
    const plain = withHome(0)
    const extra = withHome(500)
    const table = amortize({ balance: 300_000, annualRate: 0.06, payment: 1_798.65, extra: 500 }, 400)
    expect(extra[0]!.housing! - plain[0]!.housing!).toBeCloseTo(12 * 500, 4)
    const payoff = 2027 + Math.floor((table.length - 1) / 12)
    const owedBefore = (r: typeof extra, y: number) => r.find((x) => x.year === y)!.housing!
    // After payoff only carrying costs (none here) remain.
    expect(owedBefore(extra, payoff + 1)).toBe(0)
    expect(owedBefore(plain, payoff + 1)).toBeGreaterThan(0)
  })
})
