import { describe, expect, test } from 'bun:test'
import { convertPeriodSpec } from '@/app/components/report/ReportPeriodPicker.tsx'
import { resolvePeriod, shiftCalendarPeriod } from '@/ledger/reports/periods.ts'

// FR-RPT-2: report periods of a year, a quarter, a month, the year to date, the last 12 months or a custom range.
const today = '2026-11-30'

describe('report periods', () => {
  test('labels', () => {
    expect(['2026', '2026-Q3', '2026-01'].map((p) => resolvePeriod(p, today).label)).toEqual([
      '2026',
      'Q3 2026',
      'Jan 2026',
    ])
  })

  test('previous and next, across year ends', () => {
    expect(shiftCalendarPeriod('2026', -1)).toBe('2025')
    expect(shiftCalendarPeriod('2026-Q1', -1)).toBe('2025-Q4')
    expect(shiftCalendarPeriod('2026-Q4', 1)).toBe('2027-Q1')
    expect(shiftCalendarPeriod('2026-01', -1)).toBe('2025-12')
    expect(shiftCalendarPeriod('2026-12', 13)).toBe('2028-01')
  })

  test('changing the kind keeps the same point in time (the end of the period)', () => {
    expect(convertPeriodSpec('2026-11', 'quarter', today)).toBe('2026-Q4')
    expect(convertPeriodSpec('2026-Q2', 'month', today)).toBe('2026-06')
    expect(convertPeriodSpec('2025', 'month', today)).toBe('2025-12')
    expect(convertPeriodSpec('2026', 'month', today)).toBe('2026-11') // this year ends today
    expect(convertPeriodSpec('2026-02', 'year', today)).toBe('2026')
    expect(convertPeriodSpec('2026-Q1', 'custom', today)).toBe('2026-01-01~2026-03-31')
    expect(convertPeriodSpec('2026-Q1', 't12', today)).toBe('t12')
    expect(convertPeriodSpec('t12', 'year', today)).toBe('2026')
  })
})
