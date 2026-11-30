import { useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import { IncomeExpenseReport } from '@/app/components/report/IncomeExpenseReport.tsx'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { ColumnsSelect, CompareSelect, GroupSelect, HideZeroToggle } from '@/app/components/report/ReportFilters.tsx'
import { ReportPeriodPicker } from '@/app/components/report/ReportPeriodPicker.tsx'
import { ReportTable } from '@/app/components/report/ReportTable.tsx'
import { printTitle, type ReportSearch, withDefaults } from '@/app/components/report/reportSearch.ts'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { useLedger, useRangeTotalsOrEmpty, useReportTrail, useSetSearch } from '@/app/components/report/useReport.ts'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import type { IsoDate } from '@/ledger/core/IsoDate.ts'
import { reportCsvRows } from '@/ledger/reports/csv.ts'
import { buildSection, columnAmounts } from '@/ledger/reports/grouping.ts'
import { statementLayout } from '@/ledger/reports/layouts.ts'
import type { ColumnsMode } from '@/ledger/reports/multiPeriod.ts'
import { resolvePeriod } from '@/ledger/reports/periods.ts'
import { incomeStatementEntries } from '@/ledger/reports/statements.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Balance Sheet and Income Statement [FR-LED-2, FR-LED-3, RPT-LED-1, RPT-LED-2] on the report template
// [FR-RPT-1]: a period and a comparison, or multi-period columns (each month of a year, or the last N years);
// grouping by categories, roles or planning groups (and vendors for the income statement); CSV, printing and saved
// views. Account names open registers; amounts open the transactions behind them [FR-RPT-3].

const NONE: never[] = []

export type StatementSearch = ReportSearch & { columns?: Exclude<ColumnsMode, 'one'> }
export type BalanceSheetSearch = StatementSearch
export type IncomeStatementSearch = StatementSearch & { view?: 'details' }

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
  const raw = useSearch({ from: '/past/balance-sheet' })
  const search = withDefaults(raw)
  const mode = raw.columns ?? 'one'
  const set = useSetSearch<BalanceSheetSearch>()
  const ledger = useLedger()
  const { ranges, columns, label } = statementLayout(search, mode, true, todayIso())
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
            label={mode === 'one' ? 'As of the end of' : 'Year'}
            tip={REPORT_TIPS.asOf}
            kinds={mode === 'one' ? ['year', 'quarter', 'month'] : ['year']}
          />
          {mode === 'one' && (
            <span className="text-muted-foreground text-xs">Balances as of {formatDate(ranges[0]!.end)}</span>
          )}
          <ColumnsSelect value={mode} onChange={(columns) => set(columnsPatch(columns, search.period))} />
          {mode === 'one' && <CompareSelect value={search.compare} onChange={(compare) => set({ compare })} />}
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

/** Switching to multi-period columns uses the period's year (and drops the comparison). */
function columnsPatch(mode: ColumnsMode, period: string): Partial<StatementSearch> {
  if (mode === 'one') return { columns: undefined }
  const year = resolvePeriod(period, todayIso()).end.slice(0, 4)
  return { columns: mode, period: year, compare: undefined }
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
  const search = withDefaults(raw)
  const mode = raw.columns ?? 'one'
  const set = useSetSearch<IncomeStatementSearch>()
  const ledger = useLedger()
  const { ranges, columns, label } = statementLayout(search, mode, false, todayIso())
  const byVendor = search.group === 'vendor'
  // Details list each account's entries under it, so only with one column and accounts as rows.
  const details = raw.view === 'details' && !byVendor && mode === 'one'
  const { start, end } = ranges[0]!
  // Only the details view lists entries; otherwise ask for an empty range.
  const [from, to] = details ? [start, end] : ['2000-01-01', '1999-12-31']
  const transactions =
    useStoreQuery(getStoreClient(), 'transactions', 'findTransactionsForPeriod', from as IsoDate, to as IsoDate).data ??
    NONE
  const entries = useMemo(
    () => (details ? incomeStatementEntries(ledger.accounts, transactions, ledger.vendors) : new Map()),
    [details, ledger, transactions],
  )
  const title = `Income Statement ${label}`
  return (
    <IncomeExpenseReport
      label="Income Statement"
      title={title}
      printTitle={printTitle(title, search)}
      ranges={ranges}
      columns={columns}
      group={search.group}
      hideZero={search.hideZero}
      filters={
        <>
          <ReportPeriodPicker
            period={search.period}
            onChange={(period) => set({ period })}
            label={mode === 'one' ? 'Period' : 'Year'}
            tip={REPORT_TIPS.period}
            kinds={mode === 'one' ? undefined : ['year']}
          />
          {mode === 'one' && (
            <span className="text-muted-foreground text-xs">
              {formatDate(start)} – {formatDate(end)}
            </span>
          )}
          <ColumnsSelect value={mode} onChange={(columns) => set(columnsPatch(columns, search.period))} />
          {mode === 'one' && <CompareSelect value={search.compare} onChange={(compare) => set({ compare })} />}
          <GroupSelect value={search.group} onChange={(group) => set({ group })} />
          <HideZeroToggle value={search.hideZero} onChange={(hideZero) => set({ hideZero })} />
          {mode === 'one' && (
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
          )}
        </>
      }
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
  )
}
