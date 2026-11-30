import { describe, expect, test } from 'bun:test'
import { netWorthRanges } from '@/ledger/reports/charts.ts'
import { cashFlow, debtSummary, savingsRate, taxSummary } from '@/ledger/reports/finance.ts'
import { monthRanges, recentMonths, yearRanges } from '@/ledger/reports/multiPeriod.ts'
import { acct, reportFixture } from './reportFixture.ts'

// NFR-TEST-16, RPT-LED-13 to RPT-LED-16: tax summary, cash flow, savings rate and debt on the fixture ledger
// (test/fixtures/reports/reportLedger.ts), against values worked out by hand.

const f = await reportFixture()
const years = yearRanges(2026, 2, '2027-01-15') // 2025 and 2026, whole years
const split = (ranges: { start: string; end: string }[]) =>
  f.svcs.reports.rangeTotals(ranges, { splitAdjustments: true })

describe('tax summary', () => {
  test('totals by tax role', async () => {
    const sections = taxSummary(f.ledger, await split(years), 2)
    const lines = (id: string) =>
      Object.fromEntries(
        sections
          .find((s) => s.id === id)!
          .rows.filter((r) => r.depth === 0)
          .map((r) => [r.label, r.values]),
      )
    expect(lines('tax-income')).toEqual({
      Wages: [400000, 800000],
      Interest: [0, 0],
      Dividends: [0, 1500],
      'Non-taxable income (employer contributions, gifts)': [20000, 40000],
    })
    expect(lines('tax-paid')).toEqual({ 'Federal income tax withheld': [80000, 160000] })
    // HSA contributions are the 200 put in, not the 75 medical bill paid from it.
    expect(lines('tax-deductions')).toEqual({
      'Deductible giving': [50000, 30000],
      'Mortgage interest': [0, 80000],
      'Property tax': [0, 120000],
      'Medical expenses': [0, 7500],
      'HSA contributions': [0, 20000],
    })
    expect(sections.map((s) => s.totals)).toEqual([
      [420000, 841500],
      [80000, 160000],
      [50000, 257500],
    ])
  })
})

describe('cash flow statement', () => {
  test('where net income went adds up to it; revaluations and opening balances are left out', async () => {
    const lines = cashFlow(f.ledger, await split(years), await f.svcs.reports.assetTransfers(years), 2)
    const by = Object.fromEntries(lines.map((l) => [l.id, l.values]))
    // 2025: 4,200 − 1,400. Checking +2,800 − 100 − 500 (the opening balance is an adjustment); 401(k) +600.
    // 2026: 8,415 − 4,270. Checking +850; brokerage 1,000 + 15, 401(k) 1,200, HSA 200 − 75; mortgage principal
    // 1,000; the card 45 more owed. Transfers: 1,000 to the brokerage and 200 to the HSA.
    expect(by).toEqual({
      income: [420000, 841500],
      spending: [140000, 427000],
      net: [280000, 414500],
      cash: [220000, 85000],
      investments: [60000, 234000],
      property: [0, 0],
      loans: [0, 100000],
      cards: [0, -4500],
      went: [280000, 414500],
      transfers: [0, 120000],
    })
  })
})

describe('savings rate', () => {
  test('saving plus principal over gross and after-tax income, by year', async () => {
    const [y2025, y2026] = savingsRate(f.ledger, await split(years), years)
    expect(y2026).toMatchObject({ gross: 841500, afterTax: 681500, saving: 319000, principal: 95500 })
    expect(y2026!.rateOfGross).toBeCloseTo(4145 / 8415, 10) // 49.3%
    expect(y2026!.rateOfAfterTax).toBeCloseTo(4145 / 6815, 10) // 60.8%
    expect(y2025).toMatchObject({ gross: 420000, afterTax: 340000, saving: 280000, principal: 0 })
  })

  test('by month; a month without income has no rate', async () => {
    const months = monthRanges(2026, '2026-04-30')
    const points = savingsRate(f.ledger, await split(months), months)
    // January: 4,200 gross, 3,400 after 800 federal; checking +2,800 and 401(k) +600 saved, the card 120 owed.
    expect(points[0]).toMatchObject({ gross: 420000, afterTax: 340000, saving: 340000, principal: -12000 })
    expect(points[0]!.rateOfGross).toBeCloseTo(3280 / 4200, 10)
    expect(points[3]).toMatchObject({ gross: 0, rateOfGross: null, rateOfAfterTax: null })
  })
})

describe('debt summary', () => {
  test('balances, payoff progress and interest by year', async () => {
    const months = recentMonths(12, '2026-04-30')
    const rows = debtSummary(
      f.ledger,
      await f.svcs.reports.rangeTotals(netWorthRanges(months)),
      months,
      await f.svcs.reports.rangeTotals(years),
      2,
    )
    expect(rows.map((r) => [r.acctId, r.balance, r.peak, r.interest, r.interestAcctIds])).toEqual([
      [acct('mortgage'), 19900000, 20000000, [0, 80000], [acct('mortint')]],
      [acct('visa'), 4500, 12000, [0, 0], []],
    ])
    expect(rows[0]!.paidOff).toBeCloseTo(0.005, 10)
    expect(rows[1]!.paidOff).toBeCloseTo(0.625, 10)
    expect(rows[1]!.balances.slice(-4)).toEqual([12000, 4500, 4500, 4500])
  })
})
