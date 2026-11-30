import { describe, expect, test } from 'bun:test'
import { type ExpandLine, expandBudget, expandCalendarLine, monthlyTotals } from '@/engine/budget/expand.ts'
import { builtInProfiles, profileFromActuals, splitCents } from '@/engine/budget/profiles.ts'
import type { Pattern } from '@/ledger/budget/pattern.ts'
import { patternSchema } from '@/ledger/budget/pattern.ts'

// NFR-TEST-10, FR-BUD-6 to FR-BUD-11, NFR-SIM-5: calendar expansion of budget lines. Calendar facts: 2027-01-01 is a
// Friday, 2027-05-01 a Saturday, 2028-01-01 a Saturday; 2028 is a leap year.

const line = (pattern: object, id = 'l'): ExpandLine => ({
  id,
  acctId: 'acct' as never,
  pattern: patternSchema.parse(pattern) as Pattern,
})
const dates = (pattern: object, year = 2027) => expandCalendarLine(line(pattern), year).map((o) => o.date)
const monthly = { unit: 'month', every: 1 }

describe('recurring lines', () => {
  test('biweekly pay: 27 paychecks in 2027 with three in January, July and December; 26 in 2028', () => {
    const pay = { kind: 'recurring', amount: 325_000, frequency: { unit: 'week', every: 2 }, anchor: '2027-01-01' }
    const y2027 = expandCalendarLine(line(pay), 2027)
    expect(y2027).toHaveLength(27)
    expect(y2027.at(-1)?.date).toBe('2027-12-31')
    const perMonth = monthlyTotals(y2027).map((c) => c / 325_000)
    expect(perMonth).toEqual([3, 2, 2, 2, 2, 2, 3, 2, 2, 2, 2, 3])
    expect(dates(pay, 2028)).toHaveLength(26)
    expect(dates(pay, 2028)[0]).toBe('2028-01-14')
    // An anchor years back costs nothing and keeps the phase.
    expect(dates({ ...pay, anchor: '2001-01-05' })).toEqual(dates(pay))
  })

  test('weekly; twice a month; day 31 is the last day of shorter months, February included', () => {
    expect(
      dates({ kind: 'recurring', amount: 1, frequency: { unit: 'week', every: 1 }, anchor: '2027-01-04' }),
    ).toHaveLength(52)
    const semi = dates({
      kind: 'recurring',
      amount: 1,
      frequency: { unit: 'semimonth', days: [15, 31] },
      anchor: '2027-01-15',
    })
    expect(semi).toHaveLength(24)
    expect(semi.slice(2, 4)).toEqual(['2027-02-15', '2027-02-28'])
    const eom = { kind: 'recurring', amount: 1, frequency: monthly, anchor: '2027-01-31' }
    expect(dates(eom).slice(0, 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
    expect(dates(eom, 2028)[1]).toBe('2028-02-29')
    const day31 = {
      kind: 'recurring',
      amount: 1,
      frequency: { unit: 'month', every: 1, day: 31 },
      anchor: '2027-01-01',
    }
    expect(dates(day31)[1]).toBe('2027-02-28')
  })

  test('every N months, quarterly, twice a year, yearly and every N years', () => {
    const q = (every: number, unit = 'month') => ({
      kind: 'recurring',
      amount: 1,
      frequency: { unit, every },
      anchor: '2026-11-10',
    })
    expect(dates(q(3))).toEqual(['2027-02-10', '2027-05-10', '2027-08-10', '2027-11-10'])
    expect(dates(q(6))).toEqual(['2027-05-10', '2027-11-10'])
    expect(dates(q(2))).toHaveLength(6)
    expect(dates(q(1, 'year'))).toEqual(['2027-11-10'])
    // Every 3 years from 2026: due in 2029, not 2027 or 2028 (D: OQ-BUD-8).
    expect(dates(q(3, 'year'))).toEqual([])
    expect(dates(q(3, 'year'), 2029)).toEqual(['2029-11-10'])
    // A yearly item on February 29 falls on the 28th in other years.
    expect(dates({ ...q(1, 'year'), anchor: '2028-02-29' }, 2029)).toEqual(['2029-02-28'])
  })

  test('weekend shifting, per line, and across the year’s end', () => {
    const rent = { kind: 'recurring', amount: 1, frequency: monthly, anchor: '2027-01-01' }
    expect(dates({ ...rent, shift: 'earlier' })[4]).toBe('2027-04-30')
    expect(dates({ ...rent, shift: 'later' })[4]).toBe('2027-05-03')
    expect(dates(rent)[4]).toBe('2027-05-01')
    // January 1, 2028 is a Saturday: paid early, it lands on December 31, 2027, by its posted date.
    expect(dates({ ...rent, shift: 'earlier' })).toHaveLength(13)
    expect(dates({ ...rent, shift: 'earlier' }, 2028)).toHaveLength(11)
  })

  test('steps within the year apply from their date on', () => {
    const rent = {
      kind: 'recurring',
      amount: 150_000,
      frequency: monthly,
      anchor: '2027-01-01',
      steps: [
        { from: '2027-08-01', amount: 160_000 },
        { from: '2027-11-15', amount: 165_000 },
      ],
    }
    expect(monthlyTotals(expandCalendarLine(line(rent), 2027))).toEqual([
      ...Array(7).fill(150_000),
      ...Array(4).fill(160_000), // November's rent is due on the 1st, before the step on the 15th
      165_000,
    ])
  })

  test('durations: occurrence counts, end dates, and a start and end within the year', () => {
    const car = { kind: 'recurring', amount: 40_000, frequency: monthly, anchor: '2026-09-15', count: 10 }
    expect(dates(car)).toEqual(['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15', '2027-05-15', '2027-06-15'])
    expect(dates({ ...car, count: undefined, end: '2027-03-31' })).toHaveLength(3)
    const daycare = { kind: 'recurring', amount: 1, frequency: monthly, anchor: '2027-01-05', start: '2027-09-01' }
    expect(dates(daycare)).toEqual(['2027-09-05', '2027-10-05', '2027-11-05', '2027-12-05'])
    const twice = {
      kind: 'recurring',
      amount: 1,
      frequency: { unit: 'semimonth', days: [1, 15] },
      anchor: '2027-01-15',
      count: 3,
    }
    expect(dates(twice)).toEqual(['2027-01-15', '2027-02-01', '2027-02-15'])
  })
})

describe('seasonal, one-time and irregular lines', () => {
  test('seasonal weights sum to the annual total, to the cent', () => {
    for (const profile of builtInProfiles) {
      for (const annual of [100_001, 240_000, 7, 99_999_999]) {
        const occ = expandCalendarLine(line({ kind: 'seasonal', annual, profile: profile.name }), 2027)
        expect(occ.reduce((s, o) => s + o.amount, 0)).toBe(annual)
      }
    }
    expect(splitCents(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(splitCents(-100, [1, 1, 1])).toEqual([-34, -33, -33])
    const heat = monthlyTotals(
      expandCalendarLine(line({ kind: 'seasonal', annual: 240_000, profile: 'Heating' }), 2027),
    )
    expect(heat[0]).toBeGreaterThan(heat[6]!)
  })

  test('twelve monthly amounts; the budget’s own profile; a profile from actuals', () => {
    const months = [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 20]
    const occ = expandCalendarLine(line({ kind: 'seasonal', monthly: months, day: 31 }), 2027)
    expect(occ.map((o) => o.date)).toEqual(['2027-01-31', '2027-11-30', '2027-12-31'])
    const own = profileFromActuals('Pool', [0, 0, 0, 0, 100, 200, 200, 200, 100, 0, 0, 0])
    const pool = expandCalendarLine(line({ kind: 'seasonal', annual: 80_000, profile: 'Pool' }), 2027, {
      profiles: [own],
    })
    expect(monthlyTotals(pool)).toEqual([0, 0, 0, 0, 10_000, 20_000, 20_000, 20_000, 10_000, 0, 0, 0])
  })

  test('one-time lines fall in their year only; irregular lines spread evenly', () => {
    expect(dates({ kind: 'one-time', date: '2027-06-10', amount: 1_500_000 })).toEqual(['2027-06-10'])
    expect(dates({ kind: 'one-time', date: '2028-06-10', amount: 1 })).toEqual([])
    const repairs = monthlyTotals(expandCalendarLine(line({ kind: 'irregular', annual: 120_005 }), 2027))
    expect(repairs.reduce((s, v) => s + v, 0)).toBe(120_005)
    expect(repairs[0]).toBe(10_001)
    expect(repairs[11]).toBe(10_000)
  })
})

test('a 300-line budget expands in under 50 ms (NFR-SIM-5)', () => {
  const kinds = [
    {
      kind: 'recurring',
      amount: 325_000,
      frequency: { unit: 'week', every: 2 },
      anchor: '2019-01-04',
      shift: 'earlier',
    },
    {
      kind: 'recurring',
      amount: 150_000,
      frequency: monthly,
      anchor: '2020-01-31',
      steps: [{ from: '2027-08-01', amount: 1 }],
    },
    { kind: 'recurring', amount: 5_000, frequency: { unit: 'semimonth', days: [1, 15] }, anchor: '2015-01-01' },
    { kind: 'seasonal', annual: 240_000, profile: 'Heating', shift: 'later' },
    { kind: 'irregular', annual: 120_000 },
    { kind: 'one-time', date: '2027-06-10', amount: 1 },
  ]
  const lines = Array.from({ length: 300 }, (_, i) => line(kinds[i % kinds.length]!, `l${i}`))
  expandBudget(lines, 2027) // warm up
  const t0 = performance.now()
  const result = expandBudget(lines, 2027)
  const ms = performance.now() - t0
  expect(result.byLine.size).toBe(300)
  expect(ms).toBeLessThan(50)
})
