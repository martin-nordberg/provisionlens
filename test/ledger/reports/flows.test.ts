import { describe, expect, test } from 'bun:test'
import { investmentChange, moneyFlow } from '@/ledger/reports/flows.ts'
import { buildSection, columnAmounts } from '@/ledger/reports/grouping.ts'
import { reportFixture } from './reportFixture.ts'

// NFR-TEST-16, RPT-LED-17, RPT-LED-19: investment change and money flow on the fixture ledger
// (test/fixtures/reports/reportLedger.ts), against values worked out by hand.

const f = await reportFixture()

async function change(start: string, end: string, before: string) {
  const accounts = f.ledger.accounts
  const startBalances = columnAmounts(await f.svcs.reports.rangeTotals([{ start: '', end: before }]), accounts, 1)
  const growing = accounts.filter((a) =>
    ['taxable-brokerage', 'traditional-employer-plan', 'hsa', 'primary-home'].includes(a.role),
  )
  const txns = await f.svcs.reports.filterTransactions({ start, end, acctIds: growing.map((a) => a.id) })
  const firstDates = new Map((await f.svcs.reports.accountFirstDates()).map((d) => [d.acctId, d.date]))
  return investmentChange(f.ledger, txns, new Map([...startBalances].map(([k, v]) => [k, v[0]!])), firstDates)
}

describe('investment change', () => {
  test('contributions, withdrawals and market change per account', async () => {
    const rows = await change('2026-01-01', '2026-12-31', '2025-12-31')
    expect(
      rows.map((r) => [r.label, r.start, r.opened, r.contributions, r.withdrawals, r.marketChange, r.end]),
    ).toEqual([
      // 401(k): two paychecks of 400 + 200 match.
      ['Investments : 401k', 60000, 0, 120000, 0, 0, 180000],
      // Brokerage: 1,000 transferred in; 15 of dividends and 25 of market gain are its own return (FR-LED-9).
      ['Investments : Brokerage', 0, 0, 100000, 0, 4000, 104000],
      // HSA: 200 in, 75 paid to the doctor.
      ['Investments : HSA', 0, 0, 20000, 7500, 0, 12500],
      // House: revalued from 300,000 to 305,000.
      ['Property : House', 30000000, 0, 0, 0, 500000, 30500000],
    ])
    for (const r of rows) expect(r.start + r.opened + r.contributions - r.withdrawals + r.marketChange).toBe(r.end)
  })

  test('a gain booked to an investment-income account is market change; employer money is a contribution', () => {
    const ledger = {
      accounts: [
        { id: 'k401', acctType: 'ASSET', role: 'traditional-employer-plan', name: '401k', parentCtgId: 'c' },
        { id: 'gains', acctType: 'INCOME', role: 'unrealized-gains', name: 'Gains', parentCtgId: 'c' },
        { id: 'match', acctType: 'INCOME', role: 'employer-contributions', name: 'Match', parentCtgId: 'c' },
      ],
      categories: [],
    } as unknown as Parameters<typeof investmentChange>[0]
    const txn = (id: string, other: string, cents: number) =>
      ({
        id,
        postDate: '2026-06-30',
        entries: [
          { acctId: 'k401', debit: cents, credit: 0 },
          { acctId: other, debit: 0, credit: cents },
        ],
      }) as never
    const [row] = investmentChange(ledger, [txn('t1', 'gains', 7000), txn('t2', 'match', 2000)], new Map(), new Map())
    expect([row!.contributions, row!.marketChange, row!.end]).toEqual([2000, 7000, 9000])
  })

  test('an opening balance is not a market change', async () => {
    const house = (await change('2025-01-01', '2025-12-31', '2024-12-31')).find((r) => r.label === 'Property : House')!
    expect([house.start, house.opened, house.marketChange, house.end]).toEqual([0, 30000000, 0, 30000000])
  })
})

describe('money flow', () => {
  test('flows in and out add up to the income statement', async () => {
    const r = [{ start: '2026-01-01', end: '2026-12-31' }]
    const amounts = columnAmounts(await f.svcs.reports.rangeTotals(r), f.ledger.accounts, 1)
    const income = buildSection('income', 'Income', 'INCOME', 'tree', f.ledger, amounts, 1)
    const expenses = buildSection('expenses', 'Expenses', 'EXPENSE', 'tree', f.ledger, amounts, 1)
    const { nodes, links } = moneyFlow(income, expenses)
    const into = links.filter((l) => l.target === 0)
    const out = links.filter((l) => l.source === 0)
    const name = (i: number) => nodes[i]!.name
    expect(into.map((l) => [name(l.source), l.value])).toEqual([
      ['Investment income', 1500],
      ['Work', 840000],
    ])
    expect(out.map((l) => [name(l.target), l.value])).toEqual([
      ['Food', 24500],
      ['Giving', 35000],
      ['Health', 7500],
      ['Housing', 80000],
      ['Taxes', 280000],
      ['Saved and debt paid down', 414500],
    ])
    const sum = (ls: typeof links) => ls.reduce((s, l) => s + l.value, 0)
    expect(sum(into)).toBe(income.totals[0]!) // 8,415
    expect(sum(out.filter((l) => nodes[l.target]!.id !== 'saved'))).toBe(expenses.totals[0]!) // 4,270
    expect(sum(into)).toBe(sum(out))
  })

  test('spending more than income draws on savings', async () => {
    const r = [{ start: '2026-03-01', end: '2026-04-30' }]
    const amounts = columnAmounts(await f.svcs.reports.rangeTotals(r), f.ledger.accounts, 1)
    const income = buildSection('income', 'Income', 'INCOME', 'tree', f.ledger, amounts, 1)
    const expenses = buildSection('expenses', 'Expenses', 'EXPENSE', 'tree', f.ledger, amounts, 1)
    const { nodes, links } = moneyFlow(income, expenses)
    // March–April: 15 of income, 1,705 of spending, so 1,690 from savings.
    const from = nodes.findIndex((n) => n.id === 'from-savings')
    expect(links.find((l) => l.source === from)?.value).toBe(169000)
    const sum = (pick: (l: (typeof links)[number]) => boolean) => links.filter(pick).reduce((s, l) => s + l.value, 0)
    expect(sum((l) => l.target === 0)).toBe(sum((l) => l.source === 0))
  })
})
