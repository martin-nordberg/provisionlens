import { Link, useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AXIS, centsTick, ReportChart, seriesColor } from '@/app/components/charts/reportCharts.tsx'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { DrillLink } from '@/app/components/report/DrillLink.tsx'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { CompareSelect } from '@/app/components/report/ReportFilters.tsx'
import { ReportPeriodPicker } from '@/app/components/report/ReportPeriodPicker.tsx'
import { ReportTable } from '@/app/components/report/ReportTable.tsx'
import { type ReportSearch, withDefaults } from '@/app/components/report/reportSearch.ts'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { SpanSelect } from '@/app/components/report/SpanSelect.tsx'
import { useLedger, useRangeTotalsOrEmpty, useReportTrail, useSetSearch } from '@/app/components/report/useReport.ts'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { netWorthRanges } from '@/ledger/reports/charts.ts'
import { deriveCells, type LabeledRange, rangeColumns } from '@/ledger/reports/columns.ts'
import { csvCell, csvCents, reportCsvRows } from '@/ledger/reports/csv.ts'
import { cashFlow, debtSummary, savingsRate, taxSummary } from '@/ledger/reports/finance.ts'
import { statementLayout } from '@/ledger/reports/layouts.ts'
import { monthRanges, recentMonths, yearRanges } from '@/ledger/reports/multiPeriod.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents, formatPercent } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Tax Summary [RPT-LED-13], Cash Flow [RPT-LED-14], Savings Rate [RPT-LED-15] and Debt [RPT-LED-16]. All
// read accounts' roles, never their names [FR-ROLE-7].

const NONE: never[] = []
export const taxYears = [1, 2, 3] as const
export const debtYears = [1, 3, 5, 10] as const

export type TaxSummarySearch = { period: string; years?: number }
export type CashFlowSearch = Pick<ReportSearch, 'period' | 'compare'>
export type SavingsRateSearch = { period: string; by?: 'year' }
export type DebtSearch = { years?: number }

const percent = (v: number | null) => (v === null ? '—' : formatPercent(v, 1))

// ---- Tax summary ----

export function TaxSummaryPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Tax Summary"
        description="The year’s totals by tax role, to help with your return. They aren’t tax-form lines or tax advice."
      />
      {file ? <TaxSummary /> : <NoPlensFile />}
    </div>
  )
}

function TaxSummary() {
  const search = useSearch({ from: '/past/tax-summary' })
  const years = search.years ?? 1
  const set = useSetSearch<TaxSummarySearch>()
  const ledger = useLedger()
  const year = Number(search.period.slice(0, 4))
  const ranges = yearRanges(year, years, todayIso())
  const totals = useRangeTotalsOrEmpty(ranges, { splitAdjustments: true })
  const sections = useMemo(() => taxSummary(ledger, totals, ranges.length), [ledger, totals, ranges.length])
  const columns = rangeColumns(ranges.map((r) => r.label))
  const title = years === 1 ? `Tax Summary ${year}` : `Tax Summary ${year - years + 1}–${year}`
  const trail = useReportTrail(title)
  return (
    <ReportTemplate
      label="Tax Summary"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker
            period={search.period}
            onChange={(period) => set({ period })}
            label="Year"
            tip={REPORT_TIPS.period}
            kinds={['year']}
          />
          <SpanSelect
            id="tax-years"
            label="Years"
            tip={REPORT_TIPS.givingYears}
            value={years}
            choices={taxYears}
            format={(n) => (n === 1 ? 'This year only' : `${n} years`)}
            onChange={(n) => set({ years: n === 1 ? undefined : n })}
          />
          <ReportActions title={title} csvRows={() => reportCsvRows(sections, columns)} />
        </>
      }
      table={
        <ReportTable
          caption={title}
          columns={columns}
          ranges={ranges}
          sections={sections}
          hideZero={false}
          trail={trail}
        />
      }
    />
  )
}

// ---- Cash flow ----

export function CashFlowPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Cash Flow"
        description="Income and spending, and where the difference went. Revaluations and opening balances aren’t cash flow, so they’re left out."
      />
      {file ? <CashFlow /> : <NoPlensFile />}
    </div>
  )
}

function CashFlow() {
  const raw = useSearch({ from: '/past/cash-flow' })
  const search = withDefaults(raw)
  const set = useSetSearch<CashFlowSearch>()
  const ledger = useLedger()
  const { ranges, columns, label } = statementLayout(search, 'one', false, todayIso())
  const totals = useRangeTotalsOrEmpty(ranges, { splitAdjustments: true })
  const plain = ranges.map(({ start, end }) => ({ start, end }))
  const transfers = useStoreQuery(getStoreClient(), 'reports', 'assetTransfers', plain).data ?? NONE
  const lines = useMemo(
    () =>
      cashFlow(
        ledger,
        totals,
        ranges.map((_, i) => transfers[i] ?? 0),
        ranges.length,
      ),
    [ledger, totals, transfers, ranges],
  )
  const title = `Cash Flow ${label}`
  const trail = useReportTrail(title)
  return (
    <ReportTemplate
      label="Cash Flow"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker period={search.period} onChange={(period) => set({ period })} tip={REPORT_TIPS.period} />
          <CompareSelect value={search.compare} onChange={(compare) => set({ compare })} />
          <ReportActions
            title={title}
            csvRows={() => [
              ['', ...columns.map((c) => c.label)],
              ...lines.map((l) => [l.label, ...deriveCells(l.values, columns).map(csvCell)]),
            ]}
          />
        </>
      }
      table={
        <table className="w-full max-w-3xl text-sm">
          <caption className="sr-only">{title}</caption>
          <thead className="text-muted-foreground text-xs">
            <tr className="border-b">
              <th scope="col" className="py-1 text-left font-normal">
                <span className="sr-only">Line</span>
              </th>
              {columns.map((c) => (
                <th key={c.label} scope="col" className="py-1 pl-4 text-right font-normal">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr
                key={l.id}
                data-testid={`cash-flow-${l.id}`}
                className={cn('border-b border-border/50', l.total && 'border-t-2 font-semibold')}
              >
                <th
                  scope="row"
                  className={cn('py-0.5 text-left', l.total ? 'font-semibold' : 'font-normal', l.part && 'pl-5')}
                >
                  {l.id === 'cash' && <span className="sr-only">Where it went: </span>}
                  {l.label}
                </th>
                {deriveCells(l.values, columns).map((cell, i) => (
                  <td key={columns[i]!.label} className="py-0.5 pl-4 text-right tabular-nums">
                    {cell.kind === 'percent' ? (
                      percent(cell.value)
                    ) : l.drill && (l.id === 'income' || l.id === 'spending') && cell.range !== undefined ? (
                      <DrillLink
                        drill={l.drill}
                        range={ranges[cell.range]!}
                        label={`${l.label}, ${ranges[cell.range]!.label}`}
                        trail={trail}
                      >
                        {formatCents(cell.value)}
                      </DrillLink>
                    ) : (
                      formatCents(cell.value)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  )
}

// ---- Savings rate ----

export function SavingsRatePage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Savings Rate"
        description="What you saved plus the debt you paid down, as a share of your income before and after income taxes."
      />
      {file ? <SavingsRate /> : <NoPlensFile />}
    </div>
  )
}

function SavingsRate() {
  const search = useSearch({ from: '/past/savings-rate' })
  const byYear = search.by === 'year'
  const set = useSetSearch<SavingsRateSearch>()
  const ledger = useLedger()
  const today = todayIso()
  const year = Number(search.period.slice(0, 4))
  const ranges: LabeledRange[] = byYear
    ? yearRanges(year, 5, today)
    : [...monthRanges(year, today), ...yearRanges(year, 1, today).map((r) => ({ ...r, label: `All of ${r.label}` }))]
  const totals = useRangeTotalsOrEmpty(ranges, { splitAdjustments: true })
  const points = useMemo(() => savingsRate(ledger, totals, ranges), [ledger, totals, ranges])
  const chartPoints = byYear ? points : points.slice(0, -1)
  const title = byYear ? `Savings Rate ${year - 4}–${year}` : `Savings Rate ${year}`
  const header = ['', 'Gross income', 'After-tax income', 'Saved', 'Debt paid down', 'Of gross', 'Of after-tax']
  return (
    <ReportTemplate
      label="Savings Rate"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker
            period={search.period}
            onChange={(period) => set({ period })}
            label="Year"
            tip={REPORT_TIPS.period}
            kinds={['year']}
          />
          <nav aria-label="By" className="flex rounded-md border p-0.5">
            {(['month', 'year'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={(v === 'year') === byYear}
                onClick={() => set({ by: v === 'year' ? 'year' : undefined })}
                className={cn(
                  'rounded px-2 py-0.5 text-sm',
                  (v === 'year') === byYear ? 'bg-accent font-medium' : 'text-muted-foreground',
                )}
              >
                {v === 'month' ? 'By month' : 'By year'}
              </button>
            ))}
          </nav>
          <ReportActions
            title={title}
            csvRows={() => [
              header,
              ...points.map((p) => [
                p.label,
                csvCents(p.gross),
                csvCents(p.afterTax),
                csvCents(p.saving),
                csvCents(p.principal),
                p.rateOfGross === null ? '' : `${(p.rateOfGross * 100).toFixed(1)}%`,
                p.rateOfAfterTax === null ? '' : `${(p.rateOfAfterTax * 100).toFixed(1)}%`,
              ]),
            ]}
          />
        </>
      }
      chart={
        <ReportChart
          title="Savings rate"
          legend={[
            { label: 'Of gross income', color: 'var(--series-1)', bar: true },
            { label: 'Of after-tax income', color: 'var(--series-3)' },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartPoints.map((p) => ({
                label: p.label,
                gross: p.rateOfGross === null ? null : p.rateOfGross * 100,
                afterTax: p.rateOfAfterTax === null ? null : p.rateOfAfterTax * 100,
              }))}
              margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" />
              <YAxis tick={AXIS} tickFormatter={(v: number) => `${v}%`} width={48} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => `${Number(v).toFixed(1)}%`} />
              <ReferenceLine y={0} stroke="var(--muted-foreground)" />
              <Bar dataKey="gross" name="Of gross income" fill="var(--series-1)" isAnimationActive={false} />
              <Line
                dataKey="afterTax"
                name="Of after-tax income"
                stroke="var(--series-3)"
                strokeWidth={2}
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <DataTable
          caption={title}
          columns={header.map((h, i) => (i === 0 ? (byYear ? 'Year' : 'Month') : h))}
          rows={points.map((p, i) => ({
            key: p.label,
            total: !byYear && i === points.length - 1,
            testId: !byYear && i === points.length - 1 ? 'savings-year' : undefined,
            cells: [
              p.label,
              formatCents(p.gross),
              formatCents(p.afterTax),
              formatCents(p.saving),
              formatCents(p.principal),
              percent(p.rateOfGross),
              percent(p.rateOfAfterTax),
            ],
          }))}
        />
      }
    />
  )
}

// ---- Debt ----

export function DebtPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Debt"
        description="What you owe on each loan and card, how much of its highest balance is paid off, and the interest paid each year."
      />
      {file ? <Debt /> : <NoPlensFile />}
    </div>
  )
}

function Debt() {
  const search = useSearch({ from: '/past/debt' })
  const years = search.years ?? 3
  const set = useSetSearch<DebtSearch>()
  const ledger = useLedger()
  const today = todayIso()
  const months = useMemo(() => recentMonths(years * 12, today), [years, today])
  const yearCols = yearRanges(Number(today.slice(0, 4)), years, today)
  const monthTotals = useRangeTotalsOrEmpty(netWorthRanges(months))
  const yearTotals = useRangeTotalsOrEmpty(yearCols)
  const rows = useMemo(
    () => debtSummary(ledger, monthTotals, months, yearTotals, yearCols.length),
    [ledger, monthTotals, months, yearTotals, yearCols.length],
  )
  const title = 'Debt'
  const trail = useReportTrail(title)
  return (
    <ReportTemplate
      label="Debt"
      printTitle={`Debt, the last ${years === 1 ? '12 months' : `${years} years`}`}
      filters={
        <>
          <SpanSelect
            id="debt-years"
            label="Over"
            tip={REPORT_TIPS.span}
            value={years}
            choices={debtYears}
            format={(n) => (n === 1 ? 'The last 12 months' : `The last ${n} years`)}
            onChange={(n) => set({ years: n === 3 ? undefined : n })}
          />
          <ReportActions
            title={title}
            csvRows={() => [
              ['Liability', 'Balance', 'Highest balance', 'Paid off', ...yearCols.map((y) => `Interest ${y.label}`)],
              ...rows.map((r) => [
                r.label,
                csvCents(r.balance),
                csvCents(r.peak),
                r.paidOff === null ? '' : `${(r.paidOff * 100).toFixed(1)}%`,
                ...r.interest.map(csvCents),
              ]),
            ]}
          />
        </>
      }
      chart={
        <ReportChart title="Balances owed" legend={rows.map((r) => ({ label: r.label, color: seriesColor(r.acctId) }))}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={months.map((m, i) => ({
                label: m.label,
                ...Object.fromEntries(rows.map((r) => [r.acctId, r.balances[i]])),
              }))}
              margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" minTickGap={24} />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} />
              {rows.map((r) => (
                <Line
                  key={r.acctId}
                  dataKey={r.acctId}
                  name={r.label}
                  stroke={seriesColor(r.acctId)}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">No debts in this span.</p>
        ) : (
          <DataTable
            caption="Debts"
            className="max-w-4xl"
            columns={[
              'Liability',
              'Balance',
              'Highest balance',
              'Paid off',
              ...yearCols.map((y) => `Interest ${y.label}`),
            ]}
            rows={rows.map((r) => ({
              key: r.acctId,
              testId: 'debt-row',
              cells: [
                <Link
                  key="l"
                  to="/past/balance-history"
                  search={{ acct: r.acctId }}
                  className="hover:underline"
                  title="Open this account’s balance history"
                >
                  {r.label}
                </Link>,
                formatCents(r.balance),
                formatCents(r.peak),
                r.paidOff === null ? '—' : formatPercent(r.paidOff, 1),
                ...r.interest.map((v, i) =>
                  r.interestAcctIds.length > 0 ? (
                    <DrillLink
                      key={yearCols[i]!.label}
                      drill={{ acctIds: r.interestAcctIds }}
                      range={yearCols[i]!}
                      label={`Interest on ${r.label}, ${yearCols[i]!.label}`}
                      trail={trail}
                    >
                      {formatCents(v)}
                    </DrillLink>
                  ) : (
                    formatCents(v)
                  ),
                ),
              ],
            }))}
          />
        )
      }
    />
  )
}
