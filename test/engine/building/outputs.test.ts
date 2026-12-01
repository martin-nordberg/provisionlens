import { describe, expect, test } from 'bun:test'
import { householdOutputs, netWorthOf } from '@/engine/building/outputs.ts'
import type { YearRow } from '@/engine/sim/path.ts'

// FR-BLD-5: the household's outputs for the working years.

const row = (o: Partial<YearRow> & { year: number }): YearRow =>
  ({ price: 1, earnings: 0, liquid: 0, ...o }) as unknown as YearRow

describe('household outputs', () => {
  test('savings rates, the debt-free year and net worth at the hand-off', () => {
    const rows = [
      row({ year: 2027, earnings: 100_000, saved: 15_000, debtBalance: 8_000, debtPayments: 4_000, liquid: 60_000 }),
      row({
        year: 2028,
        earnings: 100_000,
        saved: 25_000,
        debtBalance: 0,
        debtPayments: 8_000,
        liquid: 90_000,
        price: 1.02,
      }),
      row({ year: 2029, liquid: 95_000, homeEquity: 10_000 }),
    ]
    const o = householdOutputs(rows)
    expect(o.savingsRate).toBeCloseTo(0.15)
    expect(o.averageSavingsRate).toBeCloseTo(0.2)
    expect(o.debtFreeYear).toBe(2028)
    expect(o.lastWorkingYear).toBe(2028)
    expect(o.netWorthAtRetirement).toBeCloseTo(90_000 / 1.02)
    expect(netWorthOf(rows[2]!)).toBe(105_000)
  })

  test('debt paid off in the first year counts; no debt at all says so; shortfall years are listed', () => {
    const first = householdOutputs([row({ year: 2027, debtBalance: 0, debtPayments: 5_000, saved: 1, earnings: 1 })])
    expect([first.hadDebt, first.debtFreeYear]).toEqual([true, 2027])
    const none = householdOutputs([row({ year: 2027, saved: 0, earnings: 50_000, savingsDrawn: 3_000 })])
    expect([none.hadDebt, none.debtFreeYear, none.shortfallYears]).toEqual([false, null, [2027]])
  })
})
