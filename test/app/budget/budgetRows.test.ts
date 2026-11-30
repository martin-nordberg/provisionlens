import { describe, expect, test } from 'bun:test'
import {
  describePattern,
  mainCents,
  patternFor,
  quickOf,
  quickPatterns,
  splitTarget,
  targetOf,
  withMainCents,
} from '@/app/budget/budgetRows.ts'
import { patternSchema } from '@/ledger/budget/pattern.ts'

// FR-BUD-13: the budget editor's row model — quick patterns, the main amount, and targets.

describe('budget rows', () => {
  test('every quick pattern makes a valid pattern of its own kind, keeping the amount', () => {
    const from = patternFor('monthly', 2027)
    const amounted = withMainCents(from, 12_345)
    for (const { value } of quickPatterns) {
      if (value === 'custom') continue
      const p = patternFor(value, 2027, amounted)
      expect(patternSchema.safeParse(p).success).toBe(true)
      expect(quickOf(p)).toBe(value)
      if (!['percentage', 'loan-payment'].includes(value)) expect(mainCents(p)).toBe(12_345)
    }
  })

  test('an unusual recurring frequency is custom; seasonal monthly amounts become a total', () => {
    const every3Weeks = patternSchema.parse({
      kind: 'recurring',
      amount: 1,
      frequency: { unit: 'week', every: 3 },
      anchor: '2027-01-01',
    })
    expect(quickOf(every3Weeks as never)).toBe('custom')
    const seasonal = { kind: 'seasonal', monthly: [1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0] } as never
    expect(mainCents(seasonal)).toBe(6)
    expect(withMainCents(seasonal, 1200)).toEqual({
      kind: 'seasonal',
      monthly: undefined,
      annual: 1200,
      profile: 'Even',
    })
  })

  test('targets and descriptions', () => {
    expect(targetOf({ acctId: 'acct1' as never })).toBe('a:acct1')
    expect(splitTarget('c:actg1')).toEqual({ acctCtgId: 'actg1' })
    expect(describePattern(withMainCents(patternFor('biweekly', 2027), 325_000))).toBe(
      '$3,250.00 every 2 weeks, starting 2027-01-01',
    )
    expect(describePattern({ kind: 'percentage', rate: 0.1, base: 'gross-income' })).toBe('10% of gross income')
    expect(describePattern({ kind: 'loan-payment', day: 31, extra: 10_000 })).toBe(
      'Loan payment on the last day plus $100.00 extra',
    )
  })
})

describe('the trailing twelve months', () => {
  test('end with the last complete month, each with its calendar month', async () => {
    const { trailingMonths } = await import('@/app/budget/startBudget.ts')
    const months = trailingMonths('2026-11-30')
    expect(months[0]).toEqual({ start: '2025-11-01', end: '2025-11-30', month: 10 })
    expect(months[11]).toEqual({ start: '2026-10-01', end: '2026-10-31', month: 9 })
    expect(trailingMonths('2027-01-15')[11]).toEqual({ start: '2026-12-01', end: '2026-12-31', month: 11 })
    expect(trailingMonths('2028-03-02')[11]!.end).toBe('2028-02-29')
  })
})
