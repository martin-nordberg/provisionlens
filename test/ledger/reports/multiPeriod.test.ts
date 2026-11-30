import { describe, expect, test } from 'bun:test'
import { type ColumnSpec, deriveCells, type LabeledRange } from '@/ledger/reports/columns.ts'
import { buildSection, columnAmounts } from '@/ledger/reports/grouping.ts'
import { monthlyAveragesLayout, statementLayout, yearOverYearLayout } from '@/ledger/reports/layouts.ts'
import { reportFixture } from './reportFixture.ts'

// NFR-TEST-16, RPT-LED-1, RPT-LED-2, RPT-LED-8, RPT-LED-9: multi-period, year-over-year and average columns on the
// fixture ledger (test/fixtures/reports/reportLedger.ts), against values worked out by hand.

const f = await reportFixture()

async function sections(ranges: LabeledRange[]) {
  const amounts = columnAmounts(await f.svcs.reports.rangeTotals(ranges), f.ledger.accounts, ranges.length)
  const s = (id: string, t: 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE') =>
    buildSection(id, id, t, 'tree', f.ledger, amounts, ranges.length)
  return {
    assets: s('a', 'ASSET'),
    liabilities: s('l', 'LIABILITY'),
    income: s('i', 'INCOME'),
    expenses: s('e', 'EXPENSE'),
  }
}

const cells = (values: number[], columns: ColumnSpec[]) => deriveCells(values, columns).map((c) => c.value)
const row = (s: { rows: { label: string; values: number[] }[] }, label: string) =>
  s.rows.find((r) => r.label === label)!.values

describe('Income Statement by month', () => {
  test('each month this year to date, and the total', async () => {
    const { ranges, columns, label } = statementLayout(
      { period: '2026', compare: 'none' },
      'months',
      false,
      '2026-11-30',
    )
    expect(label).toBe('2026 by month')
    expect(ranges.map((r) => r.label)).toEqual([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
    ])
    expect(ranges.at(-1)).toMatchObject({ start: '2026-11-01', end: '2026-11-30' })
    const { income, expenses } = await sections(ranges)
    const z = [0, 0, 0, 0, 0, 0, 0]
    // Income: Jan and Feb 4,000 salary + 200 match; Mar 15 dividends.
    expect(cells(income.totals, columns)).toEqual([420000, 420000, 1500, 0, ...z, 841500])
    // Expenses: Jan 800 federal + 120 groceries; Feb 800 mortgage interest + 45 dining + 800 federal;
    // Mar 300 church + 50 gifts; Apr 80 groceries + 1,200 property tax + 75 medical.
    expect(cells(expenses.totals, columns)).toEqual([92000, 164500, 35000, 135500, ...z, 427000])
  })

  test('a past year has all twelve months', () => {
    const { ranges } = statementLayout({ period: '2025-Q2', compare: 'none' }, 'months', false, '2026-11-30')
    expect(ranges).toHaveLength(12)
    expect(ranges[1]).toMatchObject({ start: '2025-02-01', end: '2025-02-28' })
  })
})

describe('Balance Sheet over years', () => {
  test('the end of each of the last 3 years, this one to today', async () => {
    const { ranges, columns } = statementLayout({ period: '2026', compare: 'none' }, 'years-3', true, '2026-11-30')
    expect(ranges.map((r) => [r.start, r.end, r.label])).toEqual([
      ['', '2024-12-31', 'Dec 31, 2024'],
      ['', '2025-12-31', 'Dec 31, 2025'],
      ['', '2026-11-30', 'Nov 30, 2026'],
    ])
    const { assets, liabilities } = await sections(ranges)
    const netWorth = assets.totals.map((a, i) => a - liabilities.totals[i]!)
    // 2025: checking 3,200 + 401(k) 600 + house 300,000 − mortgage 200,000 = 103,800 (the 101,000 opening plus
    // 2025's net income of 2,800). 2026: + 4,145 net income + 5,025 of revaluations = 112,970.
    expect(cells(netWorth, columns)).toEqual([0, 10380000, 11297000])
    expect(row(liabilities, 'Mortgage')).toEqual([0, 20000000, 19900000])
  })

  test('the end of each month', () => {
    const { ranges } = statementLayout({ period: '2026', compare: 'none' }, 'months', true, '2026-03-15')
    expect(ranges.map((r) => [r.end, r.label])).toEqual([
      ['2026-01-31', 'Jan 31'],
      ['2026-02-28', 'Feb 28'],
      ['2026-03-15', 'Mar 15'],
    ])
  })
})

describe('Year over Year', () => {
  test('this year to date against last year to the same date', async () => {
    const { ranges, columns } = yearOverYearLayout(2026, 1, '2026-11-30')
    expect(ranges.map((r) => r.label)).toEqual(['2025 to Nov 30', '2026 to Nov 30'])
    const { expenses } = await sections(ranges)
    // 2025 to Nov 30: 100 groceries + 800 federal (the church gift was Dec 24). Change 3,370, or 374.4%.
    const [y1, y2, change, pct] = cells(expenses.totals, columns)
    expect([y1, y2, change]).toEqual([90000, 427000, 337000])
    expect(pct).toBeCloseTo(3370 / 900, 6)
  })

  test('a past year against whole years', async () => {
    const { ranges, columns } = yearOverYearLayout(2026, 2, '2027-03-01')
    expect(ranges.map((r) => [r.label, r.end])).toEqual([
      ['2024', '2024-12-31'],
      ['2025', '2025-12-31'],
      ['2026', '2026-12-31'],
    ])
    const { expenses } = await sections(ranges)
    expect(cells(row(expenses, 'Giving'), columns)).toEqual([0, 50000, 35000, -15000, -0.3])
    expect(cells(row(expenses, 'Health'), columns)).toEqual([0, 0, 7500, 7500, null]) // no percentage from zero
  })
})

describe('Monthly Averages', () => {
  test('average and median month over the last 3 complete months', async () => {
    const { ranges, columns } = monthlyAveragesLayout(3, '2026-05-15')
    expect(ranges.map((r) => r.label)).toEqual(['Feb 2026', 'Mar 2026', 'Apr 2026'])
    const { expenses } = await sections(ranges)
    // Months of 1,645, 350 and 1,355: average 1,116.67, median 1,355, total 3,350.
    expect(cells(expenses.totals, columns)).toEqual([111667, 135500, 335000])
    expect(cells(row(expenses, 'Groceries'), columns)).toEqual([2667, 0, 8000])
  })

  test('over 12 months, most of which have no food', async () => {
    const { ranges, columns } = monthlyAveragesLayout(12, '2026-05-15')
    expect([ranges[0]!.label, ranges.at(-1)!.label]).toEqual(['May 2025', 'Apr 2026'])
    const { expenses } = await sections(ranges)
    // Food: 100 (Jul), 120 (Jan), 45 (Feb), 80 (Apr) = 345 over 12 months; most months are zero, so the median is.
    expect(cells(row(expenses, 'Food'), columns)).toEqual([2875, 0, 34500])
  })
})
