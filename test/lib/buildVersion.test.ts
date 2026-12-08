import { expect, test } from 'bun:test'
import { buildVersion } from '@/lib/buildVersion.ts'

// The version is the build's date and time [FR-PRD-2].

test('YY.MM.DD.HH.MM in 24-hour time, in the owner’s time zone', () => {
  // 13:09 UTC is 8:09 a.m. in New York in December (EST, UTC-5).
  expect(buildVersion(new Date('2026-12-08T13:09:00Z'))).toBe('26.12.08.08.09')
  // Afternoon hours are 13–23, and midnight is 00, not 24.
  expect(buildVersion(new Date('2026-12-08T20:45:00Z'))).toBe('26.12.08.15.45')
  expect(buildVersion(new Date('2026-12-09T05:00:00Z'))).toBe('26.12.09.00.00')
  // Daylight saving time: July is EDT, UTC-4.
  expect(buildVersion(new Date('2027-07-04T16:30:00Z'))).toBe('27.07.04.12.30')
})

test('the date is the owner’s, not UTC’s, near midnight', () => {
  expect(buildVersion(new Date('2027-01-01T03:59:00Z'))).toBe('26.12.31.22.59')
})

test('later builds sort after earlier ones as text', () => {
  const a = buildVersion(new Date('2026-12-08T13:09:00Z'))
  const b = buildVersion(new Date('2027-01-02T13:09:00Z'))
  expect([b, a].sort()).toEqual([a, b])
})
