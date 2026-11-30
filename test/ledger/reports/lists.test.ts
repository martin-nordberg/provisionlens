import { describe, expect, test } from 'bun:test'
import { givingKind, givingSections } from '@/ledger/reports/giving.ts'
import { columnAmounts } from '@/ledger/reports/grouping.ts'
import { yearRanges } from '@/ledger/reports/multiPeriod.ts'
import { assertionProblems } from '@/ledger/reports/review.ts'
import { vendorTotals } from '@/ledger/reports/vendors.ts'
import { acct, reportFixture, vndr } from './reportFixture.ts'

// NFR-TEST-16, RPT-LED-10, RPT-LED-12, RPT-LED-18: vendors, giving and the review queue on the fixture ledger
// (test/fixtures/reports/reportLedger.ts), against values worked out by hand.

const f = await reportFixture()
const y2026 = { start: '2026-01-01', end: '2026-12-31' }

describe('giving statement', () => {
  test('roles decide what is giving, and whether it is deductible', () => {
    expect(givingKind('charitable-giving')).toBe('deductible')
    expect(givingKind('gifts-to-people')).toBe('not-deductible')
    expect(givingKind('essential-living')).toBeNull()
  })

  test('deductible and non-deductible giving by recipient and year', async () => {
    const ranges = yearRanges(2026, 2, '2027-01-15')
    const amounts = columnAmounts(
      await f.svcs.reports.rangeTotals(ranges, { byVendor: true }),
      f.ledger.accounts,
      2,
      true,
    )
    const g = givingSections(f.ledger, amounts, 2)
    // Deductible: First Church, 500 at Christmas 2025 and 300 in March 2026.
    expect(g.deductible.rows.filter((r) => r.depth === 0).map((r) => [r.label, r.values])).toEqual([
      ['First Church', [50000, 30000]],
    ])
    // Not deductible: a 50 birthday gift with no vendor.
    expect(g.notDeductible.rows.filter((r) => r.depth === 0).map((r) => [r.label, r.values])).toEqual([
      ['No vendor', [0, 5000]],
    ])
    expect(g.total).toEqual([50000, 35000])
    expect(g.deductible.drill.acctIds).toEqual([acct('church')])
  })
})

describe('vendors', () => {
  test('spent and received per vendor; transfers count toward neither', async () => {
    const totals = await f.svcs.reports.rangeTotals([y2026], { byVendor: true })
    const v = vendorTotals(totals, f.ledger.accounts, 1)
    expect(Object.fromEntries([...v.values()].map((x) => [x.vndrId, [x.spent[0], x.received[0]]]))).toEqual({
      [vndr('grocer')]: [20000, 0],
      [vndr('church')]: [30000, 0],
      [vndr('bistro')]: [4500, 0],
      [vndr('bank')]: [80000, 0], // the mortgage interest; the principal is a transfer to the loan
    })
  })

  test('how often each vendor appears', async () => {
    const activity = await f.svcs.reports.vendorActivity(y2026)
    expect(Object.fromEntries(activity.map((a) => [a.vndrId, [a.count, a.lastDate]]))).toEqual({
      [vndr('grocer')]: [2, '2026-04-02'],
      [vndr('church')]: [1, '2026-03-01'],
      [vndr('bistro')]: [1, '2026-02-03'],
      [vndr('bank')]: [1, '2026-02-01'],
    })
  })
})

describe('review queue', () => {
  test('balance checks against the register', async () => {
    const statuses = await f.svcs.reports.assertionStatuses()
    expect(statuses.map((s) => [s.acctId, s.date, s.stated, s.balance])).toEqual([
      [acct('checking'), '2026-02-28', 688000, 688000],
      [acct('visa'), '2026-02-28', 5000, 4500],
    ])
    // Soon after: only the Visa check that disagrees.
    expect(assertionProblems(statuses, '2026-03-15', 45).map((p) => [p.kind, p.acctId])).toEqual([
      ['failed', acct('visa')],
    ])
    // Months later, both accounts' latest checks are stale too.
    expect(assertionProblems(statuses, '2026-11-30', 45).map((p) => [p.kind, p.acctId])).toEqual([
      ['failed', acct('visa')],
      ['stale', acct('checking')],
      ['stale', acct('visa')],
    ])
  })

  test('needs review and not cleared', async () => {
    const flagged = await f.svcs.reports.filterTransactions({ needsReview: true })
    expect(flagged.map((t) => t.description as string)).toEqual(['Groceries'])
    const uncleared = await f.svcs.reports.filterTransactions({ cleared: 'uncleared', end: '2026-04-05' })
    expect(uncleared.map((t) => t.postDate as string)).toEqual(['2026-04-02'])
  })
})
