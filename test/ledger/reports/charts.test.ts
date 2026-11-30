import { describe, expect, test } from 'bun:test'
import {
  accountBalanceSeries,
  assertionMarks,
  childRows,
  incomeVsSpending,
  netWorthRanges,
  netWorthSeries,
  rowPath,
  trendRows,
} from '@/ledger/reports/charts.ts'
import type { LabeledRange } from '@/ledger/reports/columns.ts'
import { buildSection, columnAmounts } from '@/ledger/reports/grouping.ts'
import { recentMonths, trailingMonths } from '@/ledger/reports/multiPeriod.ts'
import { buildRegisterLines } from '@/ledger/transactions/register.ts'
import { acct, reportFixture } from './reportFixture.ts'

// NFR-TEST-16, RPT-LED-3 to RPT-LED-7: the charts' series (which their tables show) on the fixture ledger
// (test/fixtures/reports/reportLedger.ts), against values worked out by hand.

const f = await reportFixture()
const jan2026toApr = recentMonths(4, '2026-04-30')

async function sections(ranges: LabeledRange[]) {
  const amounts = columnAmounts(await f.svcs.reports.rangeTotals(ranges), f.ledger.accounts, ranges.length)
  const s = (id: string, t: 'INCOME' | 'EXPENSE') => buildSection(id, id, t, 'tree', f.ledger, amounts, ranges.length)
  return { income: s('income', 'INCOME'), expenses: s('expenses', 'EXPENSE') }
}

describe('net worth over time', () => {
  test('month ends, carried from the opening balances', async () => {
    expect(jan2026toApr.map((m) => m.label)).toEqual(['Jan 2026', 'Feb 2026', 'Mar 2026', 'Apr 2026'])
    const totals = await f.svcs.reports.rangeTotals(netWorthRanges(jan2026toApr))
    const series = netWorthSeries(totals, f.ledger.accounts, jan2026toApr)
    // Dec 31, 2025: 103,800. Jan: +4,200 income − 800 federal − 120 groceries; Feb: +4,200 − 800 − 800 − 45;
    // Mar: −300 − 50 + 15 + 5,025 revaluations; Apr: −80 − 1,200 − 75.
    expect(series.map((p) => p.netWorth)).toEqual([10708000, 10963500, 11432500, 11297000])
    // Apr 30: checking 4,050 + brokerage 1,040 + 401(k) 1,800 + HSA 125 + house 305,000; Visa 45 + mortgage 199,000.
    expect(series.at(-1)).toMatchObject({ end: '2026-04-30', assets: 31201500, liabilities: 19904500 })
  })

  test('a span that starts before any transaction', async () => {
    const months = recentMonths(18, '2026-04-30')
    const series = netWorthSeries(await f.svcs.reports.rangeTotals(netWorthRanges(months)), f.ledger.accounts, months)
    expect(series[0]).toMatchObject({ label: 'Nov 2024', netWorth: 0 })
    expect(series[2]).toMatchObject({ label: 'Jan 2025', netWorth: 10100000 })
    expect(series[7]).toMatchObject({ label: 'Jun 2025', netWorth: 10440000 }) // + 4,200 − 800
  })
})

describe('account balance history', () => {
  test('month-end balances and balance checks', async () => {
    const checking = f.ledger.accounts.find((a) => a.id === acct('checking'))!
    const totals = await f.svcs.reports.rangeTotals(netWorthRanges(jan2026toApr))
    expect(accountBalanceSeries(totals, checking, jan2026toApr).map((p) => p.balance)).toEqual([
      600000, 688000, 553000, 405000,
    ])
    const marks = async (key: string) => {
      const a = f.ledger.accounts.find((x) => x.id === acct(key))!
      const txns = await f.svcs.transactions.findTransactionsByAccount(a.id)
      const lines = buildRegisterLines(txns, f.ledger.accounts, f.ledger.vendors, a.id, a.acctType)
      const assertions = await f.svcs.balanceAssertions.findBalanceAssertionsByAccount(a.id)
      return assertionMarks(lines, assertions, '2026-01-01', '2026-04-30')
    }
    expect(await marks('checking')).toEqual([{ date: '2026-02-28', stated: 688000, balance: 688000, matches: true }])
    // Visa on Feb 28: 120 + 45 − 120 = 45, not the 50 stated.
    expect(await marks('visa')).toEqual([{ date: '2026-02-28', stated: 5000, balance: 4500, matches: false }])
  })
})

describe('spending by category', () => {
  test('the top level, largest first, then one category’s children', async () => {
    const { expenses } = await sections([{ start: '2026-01-01', end: '2026-12-31', label: '2026' }])
    const top = childRows(expenses)
    expect(top.map((r) => [r.label, r.values[0]])).toEqual([
      ['Taxes', 280000],
      ['Housing', 80000],
      ['Giving', 35000],
      ['Food', 24500],
      ['Health', 7500],
    ])
    expect(top.reduce((s, r) => s + r.values[0]!, 0)).toBe(expenses.totals[0]!)
    const food = top.find((r) => r.label === 'Food')!
    expect(childRows(expenses, food.id).map((r) => [r.label, r.values[0]])).toEqual([
      ['Groceries', 20000],
      ['Dining', 4500],
    ])
    expect(rowPath(expenses, acct('groceries')).map((r) => r.label)).toEqual(['Food', 'Groceries'])
  })
})

describe('category trend and income vs. spending', () => {
  test('the biggest three categories by default, month by month', async () => {
    const months = trailingMonths(4, '2026-05-10')
    const { income, expenses } = await sections(months)
    const rows = trendRows([expenses, income], undefined)
    expect(rows.map((r) => r.label)).toEqual(['Taxes', 'Housing', 'Giving'])
    const food = trendRows([expenses, income], [expenses.rows.find((r) => r.label === 'Food')!.id])
    expect(food[0]!.values).toEqual([12000, 4500, 0, 8000]) // average 61.25
  })

  test('income, spending and the net by month', async () => {
    const months = trailingMonths(4, '2026-05-10')
    const { income, expenses } = await sections(months)
    expect(incomeVsSpending(income, expenses, months).map((p) => [p.income, p.spending, p.net])).toEqual([
      [420000, 92000, 328000],
      [420000, 164500, 255500],
      [1500, 35000, -33500],
      [0, 135500, -135500],
    ])
  })
})
