import { useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { CompareSelect, GroupSelect, HideZeroToggle } from '@/app/components/report/ReportFilters.tsx'
import { ReportPeriodPicker } from '@/app/components/report/ReportPeriodPicker.tsx'
import { ReportTable } from '@/app/components/report/ReportTable.tsx'
import {
  printTitle,
  type ReportFilters,
  type ReportSearch,
  withDefaults,
} from '@/app/components/report/reportSearch.ts'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { useLedger, useRangeTotalsOrEmpty, useReportTrail, useSetSearch } from '@/app/components/report/useReport.ts'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import type { IsoDate } from '@/ledger/core/IsoDate.ts'
import { type ColumnSpec, comparisonColumns, type LabeledRange } from '@/ledger/reports/columns.ts'
import { reportCsvRows } from '@/ledger/reports/csv.ts'
import { buildSection, columnAmounts } from '@/ledger/reports/grouping.ts'
import { comparisonPeriod, resolvePeriod, shortDate } from '@/ledger/reports/periods.ts'
import { incomeStatementEntries } from '@/ledger/reports/statements.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Balance Sheet and Income Statement [FR-LED-2, FR-LED-3, RPT-LED-1, RPT-LED-2] on the report template
// [FR-RPT-1]: a period (and a comparison), grouping by categories, roles or planning groups (and vendors for the
// income statement), CSV, printing and saved views. Account names open registers; amounts open the transactions
// behind them [FR-RPT-3].

const NONE: never[] = []

export type BalanceSheetSearch = ReportSearch
export type IncomeStatementSearch = ReportSearch & { view?: 'details' }

/** The report's ranges and columns for a period and its comparison. */
function periodColumns(
  search: ReportFilters,
  asOf: boolean,
): { ranges: LabeledRange[]; columns: ColumnSpec[]; label: string } {
  const today = todayIso()
  const p = resolvePeriod(search.period, today)
  const c = comparisonPeriod(p, search.compare, today)
  const range = (r: { start: string; end: string; label: string }): LabeledRange =>
    asOf ? { start: '', end: r.end, label: shortDate(r.end) } : { start: r.start, end: r.end, label: r.label }
  const ranges = [range(p), ...(c ? [range(c)] : [])]
  const columns = c
    ? comparisonColumns(ranges[0]!.label, ranges[1]!.label)
    : [{ label: ranges[0]!.label, source: { range: 0 } }]
  return { ranges, columns, label: p.label }
}

export function BalanceSheetPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader title="Balance Sheet" description="What you own and owe, and your net worth, at a date." />
      {file ? <BalanceSheet /> : <NoPlensFile />}
    </div>
  )
}

function BalanceSheet() {
  const search = withDefaults(useSearch({ from: '/past/balance-sheet' }))
  const set = useSetSearch<BalanceSheetSearch>()
  const ledger = useLedger()
  const { ranges, columns, label } = periodColumns(search, true)
  const totals = useRangeTotalsOrEmpty(ranges)
  const { assets, liabilities, netWorth } = useMemo(() => {
    const amounts = columnAmounts(totals, ledger.accounts, ranges.length)
    const assets = buildSection('assets', 'Assets', 'ASSET', search.group, ledger, amounts, ranges.length)
    const liabilities = buildSection(
      'liabilities',
      'Liabilities',
      'LIABILITY',
      search.group,
      ledger,
      amounts,
      ranges.length,
    )
    return { assets, liabilities, netWorth: assets.totals.map((a, i) => a - liabilities.totals[i]!) }
  }, [totals, ledger, ranges.length, search.group])
  const title = `Balance Sheet ${label}`
  const trail = useReportTrail(title)
  const totalLines = [{ label: 'Net worth (assets − liabilities)', values: netWorth, testId: 'net-worth' }]
  return (
    <ReportTemplate
      label="Balance Sheet"
      printTitle={printTitle(title, search)}
      filters={
        <>
          <ReportPeriodPicker
            period={search.period}
            onChange={(period) => set({ period })}
            label="As of the end of"
            tip={REPORT_TIPS.asOf}
            kinds={['year', 'quarter', 'month']}
          />
          <span className="text-muted-foreground text-xs">Balances as of {formatDate(ranges[0]!.end)}</span>
          <CompareSelect value={search.compare} onChange={(compare) => set({ compare })} />
          <GroupSelect
            value={search.group}
            onChange={(group) => set({ group })}
            allowed={['tree', 'role', 'planning']}
          />
          <HideZeroToggle value={search.hideZero} onChange={(hideZero) => set({ hideZero })} />
          <ReportActions
            title={title}
            csvRows={() => reportCsvRows([assets, liabilities], columns, totalLines, { hideZero: search.hideZero })}
          />
        </>
      }
      table={
        <ReportTable
          caption={title}
          columns={columns}
          ranges={ranges}
          sections={[assets, liabilities]}
          totalLines={totalLines}
          hideZero={search.hideZero}
          trail={trail}
        />
      }
    />
  )
}

export function IncomeStatementPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader title="Income Statement" description="Income and spending for a period." />
      {file ? <IncomeStatement /> : <NoPlensFile />}
    </div>
  )
}

function IncomeStatement() {
  const raw = useSearch({ from: '/past/income-statement' })
  const search = { ...withDefaults(raw), view: raw.view ?? 'summary' }
  const set = useSetSearch<IncomeStatementSearch>()
  const ledger = useLedger()
  const { ranges, columns, label } = periodColumns(search, false)
  const byVendor = search.group === 'vendor'
  const totals = useRangeTotalsOrEmpty(ranges, { byVendor })
  const details = search.view === 'details' && !byVendor
  const { income, expenses, netIncome } = useMemo(() => {
    const amounts = columnAmounts(totals, ledger.accounts, ranges.length, byVendor)
    const income = buildSection('income', 'Income', 'INCOME', search.group, ledger, amounts, ranges.length)
    const expenses = buildSection('expenses', 'Expenses', 'EXPENSE', search.group, ledger, amounts, ranges.length)
    return { income, expenses, netIncome: income.totals.map((v, i) => v - expenses.totals[i]!) }
  }, [totals, ledger, ranges.length, search.group, byVendor])
  const { start, end } = ranges[0]!
  const transactions =
    useStoreQuery(getStoreClient(), 'transactions', 'findTransactionsForPeriod', start as IsoDate, end as IsoDate)
      .data ?? NONE
  const entries = useMemo(
    () => (details ? incomeStatementEntries(ledger.accounts, transactions, ledger.vendors) : new Map()),
    [details, ledger, transactions],
  )
  const title = `Income Statement ${label}`
  const trail = useReportTrail(title)
  const totalLines = [{ label: 'Net income (income − expenses)', values: netIncome, testId: 'net-income' }]
  return (
    <ReportTemplate
      label="Income Statement"
      printTitle={printTitle(title, search)}
      filters={
        <>
          <ReportPeriodPicker period={search.period} onChange={(period) => set({ period })} tip={REPORT_TIPS.period} />
          <span className="text-muted-foreground text-xs">
            {formatDate(start)} – {formatDate(end)}
          </span>
          <CompareSelect value={search.compare} onChange={(compare) => set({ compare })} />
          <GroupSelect value={search.group} onChange={(group) => set({ group })} />
          <HideZeroToggle value={search.hideZero} onChange={(hideZero) => set({ hideZero })} />
          <nav aria-label="View" className="flex rounded-md border p-0.5">
            {(['summary', 'details'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={(v === 'details') === details}
                disabled={byVendor && v === 'details'}
                title={byVendor && v === 'details' ? 'Details are listed under accounts, not vendors.' : undefined}
                onClick={() => set({ view: v === 'details' ? 'details' : undefined })}
                className={cn(
                  'rounded px-2 py-0.5 text-sm capitalize disabled:opacity-50',
                  (v === 'details') === details ? 'bg-accent font-medium' : 'text-muted-foreground',
                )}
              >
                {v}
              </button>
            ))}
          </nav>
          <ReportActions
            title={title}
            csvRows={() => reportCsvRows([income, expenses], columns, totalLines, { hideZero: search.hideZero })}
          />
        </>
      }
      table={
        <ReportTable
          caption={title}
          columns={columns}
          ranges={ranges}
          sections={[income, expenses]}
          totalLines={totalLines}
          hideZero={search.hideZero}
          trail={trail}
          renderAfterRow={
            details
              ? (row) =>
                  row.kind === 'account' &&
                  (entries.get(row.drill.acctIds[0]!) ?? []).map(
                    (e: { txnId: string; date: string; label: string; amount: number }) => (
                      <tr key={`${row.id}-${e.txnId}`} className="text-muted-foreground text-xs">
                        <td className="py-0.5" style={{ paddingLeft: `${row.depth * 1.25 + 2.5}rem` }}>
                          {formatDate(e.date)} · {e.label}
                        </td>
                        <td className="py-0.5 pl-4 text-right tabular-nums">{formatCents(e.amount)}</td>
                        {columns.slice(1).map((c) => (
                          <td key={c.label} />
                        ))}
                      </tr>
                    ),
                  )
              : undefined
          }
        />
      }
    />
  )
}
