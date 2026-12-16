import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openFile } from './plensHelpers.ts'
import { go } from './reportSeed.ts'

// NFR-RPT-1, NFR-TEST-17: every ledger report renders in under 500 ms on a generated 10-year household of about
// 30,000 transactions (scripts/samples/bigLedger.ts). A report has rendered when its key figure shows a non-zero
// amount; the time runs from changing the address to that frame. Periods are last year's, so the check doesn't
// depend on how far into this year today is. Each report is timed three times and judged by the median, so one
// render slowed by the rest of the suite's load doesn't fail it [code review 2026-12-15, Q4].

const LIMIT_MS = 500
const RUNS = 3

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Milliseconds from setting the address to the first frame where `testId` shows a non-zero amount. */
function renderTime(page: Page, hash: string, testId: string): Promise<number> {
  return page.evaluate(
    ([h, id]) =>
      new Promise<number>((resolve, reject) => {
        const t0 = performance.now()
        location.hash = h
        const tick = () => {
          const el = document.querySelector(`[data-testid="${id}"]`)
          if (el && /\$(?!0\.00\b)\d[\d,]*\.\d\d/.test(el.textContent ?? '')) resolve(performance.now() - t0)
          else if (performance.now() - t0 > 30_000) reject(new Error(`${h}: ${id} never showed an amount`))
          else requestAnimationFrame(tick)
        }
        tick()
      }),
    [hash, testId] as const,
  )
}

test('every ledger report renders in under 500 ms on a 10-year, 30,000-transaction household', async ({ page }) => {
  test.setTimeout(300_000)
  const today = localToday()
  // The file is built outside the browser (entering 30,000 transactions through the app would take many minutes),
  // then opened like any other file: its change log replays into the store.
  const dir = await mkdtemp(join(tmpdir(), 'plens-'))
  const path = join(dir, 'Household.plens')
  execFileSync('bun', ['scripts/samples/bigLedgerFile.ts', path, today], { stdio: 'inherit' })
  const bytes = await readFile(path)
  await page.route('**/__big.plens', (route) => route.fulfill({ body: bytes, contentType: 'application/octet-stream' }))
  await installFsaMock(page)
  await page.goto('/?e2e')
  await page.evaluate(async () => {
    const data = new Uint8Array(await (await fetch('/__big.plens')).arrayBuffer())
    ;(window as unknown as { __fsa: { disk: Record<string, unknown> } }).__fsa.disk['Household.plens'] = data
  })
  const started = Date.now()
  await openFile(page)
  // Opened and settled: the working copy is written and the status says so.
  await expect(page.getByTestId('status-plens')).toContainText('Household.plens • Saved', { timeout: 120_000 })
  console.log(`Opened the file in ${Date.now() - started} ms`)
  await rm(dir, { recursive: true })

  const last = String(Number(today.slice(0, 4)) - 1)
  const reports: [string, string, string][] = [
    ['Balance Sheet', `#/past/balance-sheet?period=${last}`, 'net-worth'],
    ['Balance Sheet, 10 years', `#/past/balance-sheet?period=${last}&columns=years-10`, 'net-worth'],
    ['Income Statement', `#/past/income-statement?period=${last}`, 'net-income'],
    ['Income Statement by month', `#/past/income-statement?period=${last}&columns=months`, 'net-income'],
    ['Income Statement by vendor', `#/past/income-statement?period=${last}&group=vendor`, 'net-income'],
    ['Year over Year', `#/past/year-over-year?period=${last}&years=5`, 'expenses-total'],
    ['Monthly Averages', '#/past/monthly-averages?months=36', 'expenses-total'],
    ['Net Worth', '#/past/net-worth?years=10', 'net-worth-latest'],
    ['Balance History', '#/past/balance-history?years=10', 'history-latest'],
    ['Spending', `#/past/spending?period=${last}`, 'spending-total'],
    ['Category Trend', '#/past/category-trend?months=36', 'trend-total'],
    ['Income vs. Spending', '#/past/income-vs-spending?months=36', 'ivs-total'],
    ['Cash Flow', `#/past/cash-flow?period=${last}`, 'cash-flow-net'],
    ['Savings Rate', `#/past/savings-rate?period=${last}`, 'savings-year'],
    ['Debt', '#/past/debt?years=10', 'debt-row'],
    ['Tax Summary', `#/past/tax-summary?period=${last}&years=3`, 'tax-income-total'],
    ['Investment Change', `#/past/investments?period=${last}`, 'investment-total'],
    ['Money Flow', `#/past/money-flow?period=${last}`, 'flow-in'],
    ['Vendors', `#/past/vendor-report?period=${last}`, 'vendor-row'],
    ['Giving', `#/past/giving?period=${last}&years=5`, 'giving-total'],
    ['Review queue', '#/past/review', 'review-flagged'],
    ['Transaction search', '#/past/transactions', 'transactions-total'],
  ]
  const times: Record<string, number> = {}
  const runs: Record<string, number[]> = {}
  for (const [name, hash, testId] of reports) {
    runs[name] = []
    for (let r = 0; r < RUNS; r++) {
      // From a page with no ledger data, so nothing is left over from the report before.
      await go(page, '#/help/about')
      await expect(page.getByRole('heading', { name: 'About ProvisionLens' })).toBeVisible()
      runs[name].push(Math.round(await renderTime(page, hash, testId)))
    }
    times[name] = median(runs[name])
  }
  console.log('Report render times (ms), each the median of', RUNS, runs)
  const slow = Object.entries(times).filter(([, ms]) => ms >= LIMIT_MS)
  expect(slow, `reports at or over ${LIMIT_MS} ms`).toEqual([])
})
