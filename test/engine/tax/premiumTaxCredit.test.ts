import { describe, expect, test } from 'bun:test'
import { prepare } from '@/engine/model/prepare.ts'
import { premiumTaxCreditRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { applicablePercentage, povertyPercent, premiumTaxCredit } from '@/engine/tax/premiumTaxCredit.ts'
import { EngineHousehold } from '@/schema/model.ts'

// FR-RET-6, FR-TAX-10: the premium tax credit. Sources: IRC 36B; Rev. Proc. 2025-25 (2026 applicable percentages,
// 2.10% to 9.96%), https://www.irs.gov/pub/irs-drop/rp-25-25.pdf ; HHS 2025 poverty guidelines ($15,650 plus $5,500
// per person); Form 8962 instructions (monthly credit: benchmark less 1/12 of the contribution, at most the premium).

const p = premiumTaxCreditRules.params(2026).value
const months = (x: number) => new Array(12).fill(x)

describe('premium tax credit', () => {
  test('income as a share of the poverty line, and the applicable percentage', () => {
    expect(povertyPercent(42300, 2, p)).toBeCloseTo(200, 9) // 42,300 / 21,150
    expect(applicablePercentage(100, p)).toBe(0.021)
    expect(applicablePercentage(133, p)).toBeCloseTo(0.021, 12)
    expect(applicablePercentage(175, p)).toBeCloseTo(0.05395, 12) // halfway from 4.19% to 6.60%
    expect(applicablePercentage(350, p)).toBe(0.0996)
    expect(applicablePercentage(401, p)).toBeNull() // no credit above 400%
  })

  test('benchmark less the contribution, month by month, at most the premium paid', () => {
    // 200% of the poverty line: 6.60% × 42,300 = 2,791.80 a year, 232.65 a month.
    const c = premiumTaxCredit(
      { magi: 42300, householdSize: 2, benchmarkByMonth: months(1200), premiumByMonth: months(1000) },
      p,
    )
    expect(c).toBeCloseTo(12 * (1200 - 232.65), 6)
    const cheap = premiumTaxCredit(
      { magi: 42300, householdSize: 2, benchmarkByMonth: months(1200), premiumByMonth: months(600) },
      p,
    )
    expect(cheap).toBeCloseTo(12 * 600, 6)
    const over = premiumTaxCredit(
      { magi: 90000, householdSize: 1, benchmarkByMonth: months(1200), premiumByMonth: months(1000) },
      p,
    )
    expect(over).toBe(0)
  })
})

describe('in the plan', () => {
  const file = (coverage: 'aca' | 'cobra') =>
    EngineHousehold.parse({
      schemaVersion: 4,
      household: { people: { person1: { birthDate: '1966-03-01', sex: 'female', ss: { status: 'not_claiming' } } } },
      scenarios: [
        {
          id: 'b',
          name: 'B',
          accounts: [{ type: 'cash', balance: 10000, rate: 0 }],
          income: {
            streams: [{ label: 'Pension', owner: 'person1', annual: 60000, start: '2027-01', indexing: 'none' }],
          },
          expenses: { items: [{ label: 'Living', annual: 20000, start: '2027-01' }] },
          healthcare: {
            medicalInflationSpread: 0,
            pre65: { person1: { coverage, cobraMonthly: 900, acaBenchmarkMonthly: 1000 } },
          },
          assumptions: { inflation: { mean: 0, sd: 0 }, mortality: { mode: 'fixed' } },
        },
      ],
    })

  test('a marketplace plan before Medicare lowers the year’s tax by the credit', () => {
    const row = (coverage: 'aca' | 'cobra') => {
      const prep = prepare(file(coverage))
      return runDeterministic(prep, prep.candidates[0]!).rows![0]!
    }
    // MAGI 60,000 is 383% of 15,650: 9.96% × 60,000 = 5,976 a year, 498 a month. Credit min(900, 1,000 − 498) × 12.
    expect(row('cobra').totalTax - row('aca').totalTax).toBeCloseTo(502 * 12, 6)
  })
})

// C3 (code review 2026-12-15): the credit ends at 400% of the poverty line (62,600 for one person in 2027), so the
// withdrawal solver must not jump past it when a smaller withdrawal before it covers the spending.
describe('at the 400% cliff', () => {
  const file = (living: number) =>
    EngineHousehold.parse({
      schemaVersion: 4,
      household: { people: { person1: { birthDate: '1966-03-01', sex: 'female', ss: { status: 'not_claiming' } } } },
      scenarios: [
        {
          id: 'b',
          name: 'B',
          accounts: [
            { type: 'cash', balance: 0, rate: 0, targetMonths: 0 },
            { type: 'traditional_ira', owner: 'person1', balance: 500_000, return: { mean: 0, sd: 0 } },
          ],
          income: {
            streams: [{ label: 'Pension', owner: 'person1', annual: 50_000, start: '2027-01', indexing: 'none' }],
          },
          expenses: { items: [{ label: 'Living', annual: living, start: '2027-01' }] },
          healthcare: {
            medicalInflationSpread: 0,
            pre65: { person1: { coverage: 'aca', cobraMonthly: 900, acaBenchmarkMonthly: 1000 } },
          },
          assumptions: { inflation: { mean: 0, sd: 0 }, mortality: { mode: 'fixed' } },
        },
      ],
    })
  const row = (living: number) => {
    const prep = prepare(file(living))
    return runDeterministic(prep, prep.candidates[0]!).rows![0]!
  }

  test('a household that can stay under it does, keeping the credit', () => {
    const r = row(50_400)
    expect(r.magi).toBeLessThanOrEqual(62_600)
    // About 12,400 drawn and 1,200 of tax, not 19,900 and 8,700 past the cliff.
    expect(r.withdrawals[1]!).toBeLessThan(12_600)
    expect(r.totalTax).toBeLessThan(1_500)
  })

  test('one that can’t goes past it', () => {
    expect(row(51_000).magi).toBeGreaterThan(62_600)
  })
})
