import { describe, expect, test } from 'bun:test'
import { givingOverLife, incomeOverLife, lifeNetWorth, spendingOverLife, taxesOverLife } from '@/engine/goals/life.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { fanSummary } from '@/engine/recommend/fan.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { runDetailShard } from '@/engine/sim/monteCarlo.ts'
import { EngineHousehold } from '@/schema/model.ts'

// P9.13 [RPT-LIFE-1 to RPT-LIFE-6, FR-RPT-4, FR-RPT-8]: the net worth chart's past is the ledger's month ends as
// RPT-LED-3 gives them, and its future is the Console's fan (the detail run's net worth through fanSummary).

const file = EngineHousehold.parse({
  schemaVersion: 4,
  household: {
    baseDate: '2027-01',
    state: 'TX',
    people: { person1: { birthDate: '1980-04-10', sex: 'female', ss: { status: 'not_claiming' } } },
  },
  scenarios: [
    {
      id: 'base',
      name: 'Base',
      work: { person1: { salary: 100_000, realGrowth: 0, retireAt: '2045-06' } },
      accounts: [
        { id: 'cash', type: 'cash', balance: 30_000 },
        { id: 'brokerage', type: 'taxable', balance: 150_000 },
      ],
      expenses: {
        items: [
          { label: 'Living', annual: 60_000, start: '2027-01' },
          { label: 'Church', annual: 5_000, start: '2027-01', deductible: 'charity' },
        ],
      },
      goals: [{ id: 'car', name: 'Car', amount: 30_000, date: '2030-06' }],
      simulation: { paths: 100 },
    },
  ],
})
const prep = prepare(file)

describe('net worth, past and future [RPT-LIFE-1]', () => {
  const detail = runDetailShard(prep, { seed: 1, pathStart: 0, pathEnd: 100, claim: fraKey(prep) })
  const fan = fanSummary(detail.netWorth, 100, detail.years, prep.baseYear)
  const past = [
    { end: '2026-10-31', netWorth: 171_000 },
    { end: '2026-11-30', netWorth: 175_500 },
    { end: '2026-12-31', netWorth: 179_250 },
  ]

  test('the past passes through as the ledger gives it; the future is the Console’s fan', () => {
    const pts = lifeNetWorth(past, fan, { dollars: 'real', baseYear: 2027, meanInflation: 0.025 })
    expect(pts.slice(0, 3).map((p) => p.actual)).toEqual([171_000, 175_500, 179_250])
    expect(pts[2]!.x).toBe(2027)
    const future = pts.slice(3)
    expect(future).toHaveLength(fan.length)
    future.forEach((p, i) => {
      expect(p.p50).toBe(fan[i]!.p50)
      expect(p.p10).toBe(fan[i]!.p10)
      expect(p.x).toBe(fan[i]!.year + 1)
    })
  })

  test('projected values follow the nominal setting (FR-RPT-8); actuals stay as recorded', () => {
    const pts = lifeNetWorth(past, fan, { dollars: 'nominal', baseYear: 2027, meanInflation: 0.025 })
    expect(pts[0]!.actual).toBe(171_000)
    const y2030 = pts.find((p) => p.label === '2030 end')!
    expect(y2030.p50).toBeCloseTo(fan.find((f) => f.year === 2030)!.p50 * 1.025 ** 3, 6)
  })
})

describe('income, taxes, spending and giving over life [RPT-LIFE-2, RPT-LIFE-3, RPT-LIFE-5, RPT-LIFE-6]', () => {
  const rows = runDeterministic(prep, fraKey(prep)).rows!

  test('income sources and taxes by year, in today’s dollars', () => {
    const inc = incomeOverLife(rows, 'real')
    expect(inc[0]!.wages).toBeCloseTo(rows[0]!.earnings, 6)
    const late = inc.find((r) => r.year === 2060)!
    expect(late.wages).toBe(0)
    expect(late.socialSecurity).toBeGreaterThan(0)
    const tax = taxesOverLife(rows, 'nominal')
    expect(tax[0]!.federal).toBe(rows[0]!.federalTax)
  })

  test('spending splits into living, housing, debts, healthcare and goals that add up', () => {
    const sp = spendingOverLife(rows, 'nominal')
    const y = sp.find((r) => r.year === 2030)!
    const row = rows.find((r) => r.year === 2030)!
    expect(y.goals).toBeCloseTo(row.goals![0]!.paid, 6)
    expect(y.living + y.housing + y.debts + y.goals).toBeCloseTo(row.expenses, 6)
  })

  test('planned giving: the charitable line each year', () => {
    const g = givingOverLife(prep, rows, 'real')
    expect(g[0]!.planned).toBeCloseTo(5_000, 6)
  })
})
