import { describe, expect, test } from 'bun:test'
import { deriveCells, median, rangeColumns } from '@/ledger/reports/columns.ts'
import { csvCents, csvField, reportCsvRows, toCsv } from '@/ledger/reports/csv.ts'
import { drilledAmount } from '@/ledger/reports/drill.ts'
import { buildSection, columnAmounts, type Grouping, type ReportSection } from '@/ledger/reports/grouping.ts'
import { comparisonPeriod, isPeriodSpec, resolvePeriod } from '@/ledger/reports/periods.ts'
import { acct, reportFixture, vndr } from './reportFixture.ts'

// NFR-TEST-16, FR-RPT-2, FR-RPT-3, FR-RPT-5, FR-RPT-6: the report framework on the fixture ledger
// (test/fixtures/reports/reportLedger.ts), against totals worked out by hand.

const f = await reportFixture()
const ranges = [
  { start: '2025-01-01', end: '2025-12-31' },
  { start: '2026-01-01', end: '2026-12-31' },
]

async function section(acctType: 'INCOME' | 'EXPENSE' | 'ASSET', grouping: Grouping, rs = ranges) {
  const byVendor = grouping === 'vendor'
  const totals = await f.svcs.reports.rangeTotals(rs, { byVendor })
  const amounts = columnAmounts(totals, f.ledger.accounts, rs.length, byVendor)
  return buildSection(acctType, acctType, acctType, grouping, f.ledger, amounts, rs.length)
}

const byLabel = (s: ReportSection, depth = 0) =>
  Object.fromEntries(s.rows.filter((r) => r.depth === depth).map((r) => [r.label, r.values]))

describe('totals and grouping', () => {
  test('by the category tree, for two years', async () => {
    const s = await section('EXPENSE', 'tree')
    // 2025: groceries 100, federal 800, church 500 = 1,400.
    // 2026: groceries 120 + 80, dining 45, federal 1,600, property tax 1,200, mortgage interest 800, church 300,
    //       gifts 50, medical 75 = 4,270.
    expect(byLabel(s)).toEqual({
      Food: [10000, 24500],
      Giving: [50000, 35000],
      Health: [0, 7500],
      Housing: [0, 80000],
      Taxes: [80000, 280000],
    })
    expect(s.totals).toEqual([140000, 427000])
    expect(byLabel(s, 1).Groceries).toEqual([10000, 20000])
  })

  test('by role', async () => {
    const s = await section('INCOME', 'role')
    // 2026: two paychecks of 4,000 salary and 200 match; 15 dividends.
    expect(byLabel(s)).toEqual({
      'Wages and salary': [400000, 800000],
      'Employer retirement contributions': [20000, 40000],
      Interest: [0, 0],
      Dividends: [0, 1500],
    })
    expect(s.totals).toEqual([420000, 841500])
    // Accounts under a role are labeled with their category path.
    expect(s.rows[1]!.label).toBe('Work : Salary')
  })

  test('by planning group', async () => {
    const s = await section('EXPENSE', 'planning')
    expect(byLabel(s)).toEqual({
      Needs: [10000, 20000],
      Wants: [0, 4500],
      Housing: [0, 120000], // property tax
      Healthcare: [0, 7500],
      Giving: [50000, 35000],
      Taxes: [80000, 160000],
      'Debt interest': [0, 80000],
    })
    expect(s.totals).toEqual([140000, 427000])
  })

  test('by vendor, with transactions without one last', async () => {
    const s = await section('EXPENSE', 'vendor')
    expect(s.rows.filter((r) => r.depth === 0).map((r) => r.label)).toEqual([
      'Bank of Home',
      'Bistro',
      'Corner Grocer',
      'First Church',
      'No vendor',
    ])
    // No vendor in 2026: federal 1,600 + property tax 1,200 + gifts 50 + medical 75 = 2,925.
    expect(byLabel(s)['No vendor']).toEqual([80000, 292500])
    expect(byLabel(s)['Corner Grocer']).toEqual([10000, 20000])
    expect(s.totals).toEqual([140000, 427000])
  })

  test('balances as of a date (an empty start)', async () => {
    const s = await section('ASSET', 'tree', [{ start: '', end: '2026-04-30' }])
    // Checking: 1,000 + 2,800 − 100 − 500 (2025) + 2,800 − 1,800 − 120 + 2,800 − 300 − 50 − 1,000 − 80 − 1,200 − 200.
    expect(byLabel(s, 1).Checking).toEqual([405000])
    // Brokerage 1,000 + 15 + 25; 401(k) 3 × 600; HSA 200 − 75; house 300,000 + 5,000.
    expect(byLabel(s)).toEqual({ Bank: [405000], Investments: [104000 + 180000 + 12500], Property: [30500000] })
  })
})

describe('balances as of several dates', () => {
  test('are the same as asking for each date alone, mixed with other ranges in any order', async () => {
    const key = (t: { acctId: string; vndrId: string | null; adjustment: boolean; debit: number; credit: number }) =>
      `${t.acctId}|${t.vndrId}|${t.adjustment}|${t.debit}|${t.credit}`
    const one = async (r: { start: string; end: string }, options = {}) =>
      (await f.svcs.reports.rangeTotals([r], options)).map(key).sort()
    const ranges = [
      { start: '', end: '2026-04-30' },
      { start: '2026-01-01', end: '2026-12-31' },
      { start: '', end: '2025-06-30' },
      { start: '', end: '2026-02-28' },
    ]
    for (const options of [{}, { byVendor: true, splitAdjustments: true }]) {
      const all = await f.svcs.reports.rangeTotals(ranges, options)
      for (const [i, r] of ranges.entries()) {
        expect(
          all
            .filter((t) => t.col === i)
            .map(key)
            .sort(),
        ).toEqual(await one(r, options))
      }
    }
  })
})

describe('drill-down', () => {
  test('every row’s transactions add up to its amount', async () => {
    const typeOf = new Map(f.ledger.accounts.map((a) => [a.id as string, a.acctType]))
    for (const grouping of ['tree', 'role', 'planning', 'vendor'] as const) {
      const s = await section('EXPENSE', grouping)
      for (const row of s.rows) {
        for (const [i, r] of ranges.entries()) {
          const txns = await f.svcs.reports.filterTransactions({ ...r, ...row.drill })
          const ids = new Set(row.drill.acctIds)
          expect(txns.reduce((sum, t) => sum + drilledAmount(t, ids, typeOf), 0)).toBe(row.values[i]!)
        }
      }
    }
  })
})

describe('transaction filters', () => {
  const count = async (filter: Parameters<typeof f.svcs.reports.filterTransactions>[0]) =>
    (await f.svcs.reports.filterTransactions(filter)).length

  test('each filter narrows', async () => {
    expect(await count({})).toBe(20)
    expect(await count({ needsReview: true })).toBe(1)
    expect(await count({ text: 'church' })).toBe(2) // the vendor's name
    expect(await count({ text: 'GROCER' })).toBe(3)
    expect(await count({ vndrId: vndr('church'), start: '2026-01-01' })).toBe(1)
    expect(await count({ vndrId: 'none', start: '2026-01-01', end: '2026-01-31' })).toBe(1)
    // Entries of exactly 1,000.00: the opening checking balance, the mortgage principal, the brokerage transfer.
    expect(await count({ minCents: 100000, maxCents: 100000 })).toBe(3)
    expect(await count({ acctIds: [acct('visa')] })).toBe(3)
    expect(await count({ acctIds: [] })).toBe(0)
    expect(await count({ limit: 5 })).toBe(5)
  })

  test('results are oldest first, with their entries', async () => {
    const txns = await f.svcs.reports.filterTransactions({ acctIds: [acct('visa')] })
    expect(txns.map((t) => t.date as string)).toEqual(['2026-01-20', '2026-02-03', '2026-02-10'])
    expect(txns[0]!.entries).toHaveLength(2)
  })
})

describe('periods and comparisons', () => {
  const today = '2026-11-30'
  test('specs', () => {
    for (const ok of ['2026', '2026-Q3', '2026-11', 'ytd', 't12', '2026-01-05~2026-03-31'])
      expect(isPeriodSpec(ok)).toBe(true)
    for (const bad of ['26', '2026-13', '2026-03-31~2026-01-01', '2026-02-30~2026-03-01', 'x']) {
      expect(isPeriodSpec(bad)).toBe(false)
    }
  })

  test('resolution', () => {
    expect(resolvePeriod('2026', today)).toMatchObject({ start: '2026-01-01', end: today, label: '2026' })
    expect(resolvePeriod('2025', today)).toMatchObject({ start: '2025-01-01', end: '2025-12-31' })
    expect(resolvePeriod('2026-Q3', today)).toMatchObject({ start: '2026-07-01', end: '2026-09-30', label: 'Q3 2026' })
    expect(resolvePeriod('ytd', today)).toMatchObject({ start: '2026-01-01', end: today, label: '2026 to date' })
    expect(resolvePeriod('t12', today)).toMatchObject({ start: '2025-12-01', end: today, label: 'Last 12 months' })
    expect(resolvePeriod('2026-01-05~2026-03-31', today).label).toBe('Jan 5 – Mar 31, 2026')
  })

  const cmp = (spec: string, c: 'previous' | 'last-year') => {
    const p = comparisonPeriod(resolvePeriod(spec, today), c, today)!
    return [p.start, p.end]
  }
  test('comparisons', () => {
    expect(cmp('2026-Q1', 'previous')).toEqual(['2025-10-01', '2025-12-31'])
    expect(cmp('2026-Q1', 'last-year')).toEqual(['2025-01-01', '2025-03-31'])
    expect(cmp('2026-03', 'previous')).toEqual(['2026-02-01', '2026-02-28'])
    // This year runs to today, so it's compared with last year to the same day.
    expect(cmp('2026', 'previous')).toEqual(['2025-01-01', '2025-11-30'])
    expect(cmp('2025', 'previous')).toEqual(['2024-01-01', '2024-12-31'])
    expect(cmp('t12', 'previous')).toEqual(['2024-12-01', '2025-11-30'])
    expect(cmp('ytd', 'previous')).toEqual(['2025-01-01', '2025-11-30'])
    expect(cmp('2028-02-29~2028-03-31', 'last-year')).toEqual(['2027-02-28', '2027-03-31'])
    expect(comparisonPeriod(resolvePeriod('2026', today), 'none', today)).toBeNull()
  })
})

describe('columns and CSV', () => {
  test('derived cells', () => {
    const cells = deriveCells(
      [100, 150, 0],
      [
        { label: 'a', source: { range: 1 } },
        { label: 'change', source: { change: [0, 1] } },
        { label: '%', source: { percentChange: [0, 1] } },
        { label: '% from zero', source: { percentChange: [2, 1] } },
        { label: 'avg', source: { average: [0, 1, 2] } },
        { label: 'median', source: { median: [0, 1, 2] } },
      ],
    )
    expect(cells.map((c) => c.value)).toEqual([150, 50, 0.5, null, 83, 100])
    expect(median([4, 1, 3, 2])).toBe(3) // (2 + 3) / 2 rounds to 3
  })

  test('CSV', async () => {
    expect(toCsv([['a', 'b,c', 'say "hi"', ' x']])).toBe('a,"b,c","say ""hi""", x\r\n')
    expect([csvCents(-123456), csvCents(5), csvCents(0)]).toEqual(['-1234.56', '0.05', '0.00'])
    const s = await section('INCOME', 'tree')
    const rows = reportCsvRows([s], rangeColumns(['2025', '2026']), [{ label: 'Net', values: [1, 2] }], {
      hideZero: true,
    })
    expect(rows[0]).toEqual(['', '2025', '2026'])
    expect(rows).toContainEqual(['  Work', '4200.00', '8400.00'])
    expect(rows).toContainEqual(['    Salary', '4000.00', '8000.00'])
    expect(rows.some((r) => r[0]?.trim() === 'Interest')).toBe(false) // a zero row, hidden
    expect(rows.at(-2)).toEqual(['Total income', '4200.00', '8415.00'])
    expect(rows.at(-1)).toEqual(['Net', '0.01', '0.02'])
  })
})

// S7 (code review 2026-12-15): a vendor name or description from a bank file can be a spreadsheet formula. OWASP, "CSV
// Injection", https://owasp.org/www-community/attacks/CSV_Injection: prefix text starting with =, +, -, @, tab or CR.
describe('CSV fields are kept from running as formulas', () => {
  test('text starting with a formula character gets an apostrophe; numbers and plain text don’t', () => {
    expect(csvField('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`)
    expect(csvField('+1 555 0100')).toBe("'+1 555 0100")
    expect(csvField('-cmd')).toBe("'-cmd")
    expect(csvField('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvField('\tTab')).toBe("'\tTab")
    expect(csvField('-1234.56')).toBe('-1234.56')
    expect(csvField('-12.5%')).toBe('-12.5%')
    expect(csvField('Groceries')).toBe('Groceries')
    expect(csvField('a\rb')).toBe('"a\rb"')
  })

  test('in a whole table', () => {
    expect(toCsv([['=1+2', '-100.00']])).toBe(`'=1+2,-100.00\r\n`)
  })
})
