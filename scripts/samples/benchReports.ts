// Dev CLI: times the reports' store queries on the generated 10-year ledger (scripts/samples/bigLedger.ts) under
// bun:sqlite. The browser's SQLite WASM is slower; test/e2e/reportSpeed.e2e.ts checks NFR-RPT-1 there.
// Usage: bun scripts/samples/benchReports.ts
import { netWorthRanges } from '../../src/ledger/reports/charts.ts'
import { monthRanges, recentMonths, trailingMonths, yearRanges } from '../../src/ledger/reports/multiPeriod.ts'
import { openBunDriver } from '../../src/store/driver/bunSqlite.ts'
import { createLedgerFile } from '../../src/store/ledger/ledgerFile.ts'
import { LedgerSession } from '../../src/store/ledger/session.ts'
import { bigLedgerCommands } from './bigLedger.ts'

const today = '2026-11-30'
const opened = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Bench' })
const session = new LedgerSession(opened.store, opened.origId, () => {})
const commands = bigLedgerCommands({ end: today })
let t = performance.now()
for (let i = 0; i < commands.length; i += 5000) await session.commandBatch(commands.slice(i, i + 5000))
console.log(`loaded ${commands.length} commands in ${Math.round(performance.now() - t)} ms`)

const r = opened.store.svcs.reports
const time = async (label: string, fn: () => Promise<unknown>) => {
  t = performance.now()
  const out = await fn()
  const n = Array.isArray(out) ? out.length : 1
  console.log(`${label.padEnd(36)} ${(performance.now() - t).toFixed(1).padStart(7)} ms  (${n} rows)`)
}
await time('year totals', () => r.rangeTotals([{ start: '2026-01-01', end: today }]))
await time('year totals by vendor', () => r.rangeTotals([{ start: '2026-01-01', end: today }], { byVendor: true }))
await time('balance sheet as of today', () => r.rangeTotals([{ start: '', end: today }]))
await time('months of the year', () => r.rangeTotals(monthRanges(2026, today)))
await time('10 years', () => r.rangeTotals(yearRanges(2026, 10, today)))
await time('net worth, 120 months', () => r.rangeTotals(netWorthRanges(recentMonths(120, today))))
await time('36 complete months', () => r.rangeTotals(trailingMonths(36, today)))
await time('split adjustments, year', () =>
  r.rangeTotals([{ start: '2026-01-01', end: today }], { splitAdjustments: true }),
)
await time('asset transfers, year', () => r.assetTransfers([{ start: '2026-01-01', end: today }]))
await time('assertion statuses', () => r.assertionStatuses())
await time('vendor activity, year', () => r.vendorActivity({ start: '2026-01-01', end: today }))
await time('search, everything (10,000)', () => r.filterTransactions({}))
await time('search, needs review', () => r.filterTransactions({ needsReview: true }))
await time('search, text', () => r.filterTransactions({ text: 'coffee' }))
await time('first dates', () => r.accountFirstDates())
