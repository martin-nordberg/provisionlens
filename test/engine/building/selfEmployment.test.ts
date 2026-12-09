import { describe, expect, test } from 'bun:test'
import {
  employerLimit,
  qualifiedBusinessIncome,
  safeHarbor,
  selfEmployedRate,
  selfEmploymentTax,
  soloContribution,
} from '@/engine/building/selfEmployment.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { limitRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { EngineHousehold } from '@/schema/model.ts'

// FR-BLD-8 to FR-BLD-11, NFR-TEST-11: self-employment tax, SEP IRA and solo 401(k) limits, the QBI amount and the
// estimated-tax safe harbor, from their IRS sources, and a worked example of a self-employed household's year.

const L = limitRules.params(2026).value

describe('self-employment tax (Schedule SE; IRC 1401, 1402, 164(f))', () => {
  test('$100,000 of net profit: 92.35% is net earnings, taxed at 15.3%; half is deductible', () => {
    const r = selfEmploymentTax(100_000, 0, 184_500, 'single')
    // 100,000 × 0.9235 = 92,350; × 12.4% = 11,451.40; × 2.9% = 2,678.15; total 14,129.55.
    expect(r.seTax).toBeCloseTo(14_129.55, 6)
    expect(r.halfSe).toBeCloseTo(7_064.775, 6)
  })

  test('the Social Security wage base is shared with W-2 wages (Schedule SE line 8)', () => {
    // 2026 base $184,500 less $180,000 of wages leaves $4,500 for SE earnings of $46,175.
    const r = selfEmploymentTax(50_000, 180_000, 184_500, 'single')
    expect(r.seTax).toBeCloseTo(4_500 * 0.124 + 46_175 * 0.029, 6)
  })
})

describe('retirement plans for the self-employed (IRS Pub 560)', () => {
  test('the self-employed rate: a 25% plan rate is 20% of net earnings (Rate Table for Self-Employed)', () => {
    expect(selfEmployedRate(0.25)).toBeCloseTo(0.2, 12)
    expect(selfEmployedRate(0.1)).toBeCloseTo(0.090909, 6)
  })

  test('a SEP IRA: 20% of net profit less half the SE tax, within 415(c) and 401(a)(17)', () => {
    expect(employerLimit(100_000, 7_064.775, 0.25, L)).toBeCloseTo(18_587.045, 6)
    // At $500,000 of profit the $72,000 annual additions limit binds.
    expect(employerLimit(500_000, 20_000, 0.25, L)).toBe(72_000)
    expect(L.compensation).toBe(360_000) // 401(a)(17), Notice 2025-67
  })

  test('a solo 401(k): deferrals share the 402(g) limit; the employer adds 20%; both within 415(c)', () => {
    const base = { netProfit: 100_000, halfSe: 7_064.775, age: 45, otherDeferrals: 0, employerRate: 0.2, limits: L }
    const r = soloContribution({ ...base, electedDeferral: 30_000 })
    expect(r.deferral).toBe(24_500)
    expect(r.capped).toBe(5_500)
    expect(r.employer).toBeCloseTo(18_587.045, 6)
    // With $20,000 already deferred at a day job, $4,500 is left.
    expect(soloContribution({ ...base, electedDeferral: 30_000, otherDeferrals: 20_000 }).deferral).toBe(4_500)
    // Age 55 adds the $8,000 catch-up.
    expect(soloContribution({ ...base, electedDeferral: 40_000, age: 55 }).deferral).toBe(32_500)
    // High profit: deferral plus employer stop at $72,000 (catch-up excluded).
    const high = soloContribution({ ...base, netProfit: 400_000, halfSe: 15_000, electedDeferral: 24_500 })
    expect(high.deferral + high.employer).toBe(72_000)
  })
})

describe('qualified business income and estimated tax', () => {
  test('QBI is net profit less half the SE tax, SE health insurance and retirement contributions (Reg. 1.199A-3)', () => {
    expect(qualifiedBusinessIncome(100_000, 7_064.775, 6_000, 18_587.045)).toBeCloseTo(68_348.18, 2)
  })

  test('the safe harbor: the lesser of 90% of this year or 100% (110% over $150,000 AGI) of last (IRC 6654(d))', () => {
    const base = { priorTax: 20_000, currentTax: 30_000, withholding: 5_000, status: 'single' as const }
    expect(safeHarbor({ ...base, priorAgi: 120_000 })).toEqual({ required: 20_000, perQuarter: 3_750, needed: true })
    expect(safeHarbor({ ...base, priorAgi: 200_000 }).perQuarter).toBeCloseTo(4_250, 6)
    expect(safeHarbor({ ...base, currentTax: 10_000, priorAgi: 120_000 }).required).toBe(9_000)
    // Under $1,000 owed after withholding: no estimated payments needed (IRC 6654(e)(1)).
    expect(safeHarbor({ ...base, currentTax: 5_900, priorAgi: 120_000 }).needed).toBe(false)
  })
})

describe('a self-employed household’s year in the simulation', () => {
  test('SE tax, the SEP deduction, SE health insurance and QBI reach the tax return', () => {
    const file = EngineHousehold.parse({
      schemaVersion: 4,
      household: {
        baseDate: '2027-01',
        state: 'TX',
        people: { person1: { birthDate: '1985-02-01', sex: 'male', ss: { status: 'not_claiming' } } },
      },
      scenarios: [
        {
          id: 'a',
          name: 'A',
          work: {
            person1: {
              retireAt: '2050-01',
              businesses: [
                {
                  label: 'Design studio',
                  netProfit: 100_000,
                  realGrowth: 0,
                  plan: { kind: 'sep', account: 'sep', employerRate: 0.2 },
                  healthInsurance: 6_000,
                },
              ],
            },
          },
          accounts: [
            { id: 'sep', type: 'traditional_ira', owner: 'person1', balance: 0 },
            { type: 'taxable', balance: 50_000 },
          ],
          expenses: { items: [{ label: 'Living', annual: 40_000, start: '2027-01' }] },
          assumptions: { mortality: { mode: 'fixed' }, inflation: { mean: 0 } },
        },
      ],
    })
    const prep = prepare(file)
    const y = runDeterministic(prep, prep.people[0].age.fraMonth).rows![0]!
    // With no inflation the profit is exactly $100,000, and the 2027 wage base ($192,300) is above it.
    expect(y.earnings).toBeCloseTo(100_000, 6)
    const half = 7_064.775
    const sep = 0.2 * (100_000 - half)
    expect(y.payrollTax).toBeCloseTo(14_129.55, 4)
    expect(y.contributions!).toBeCloseTo(sep, 4)
    // AGI: profit less half the SE tax, the SEP contribution and the health insurance, plus the taxable account's
    // dividends.
    const dividends = y.investmentIncome
    expect(y.agi).toBeCloseTo(100_000 - half - sep - 6_000 + dividends, 4)
    expect(y.stateTax).toBe(0)
  })
})
