import { useNavigate, useSearch } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
} from 'recharts'
import { AXIS, centsTick, ReportChart, roleColors, seriesColor } from '@/app/components/charts/reportCharts.tsx'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { DrillLink, drillSearch } from '@/app/components/report/DrillLink.tsx'
import { useIncomeExpense } from '@/app/components/report/IncomeExpenseReport.tsx'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { GroupSelect } from '@/app/components/report/ReportFilters.tsx'
import { ReportPeriodPicker } from '@/app/components/report/ReportPeriodPicker.tsx'
import { ReportTable } from '@/app/components/report/ReportTable.tsx'
import { type ReportSearch, withDefaults } from '@/app/components/report/reportSearch.ts'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { SpanSelect } from '@/app/components/report/SpanSelect.tsx'
import { useReportTrail, useSetSearch } from '@/app/components/report/useReport.ts'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { childRows, incomeVsSpending, rowPath, trendRows } from '@/ledger/reports/charts.ts'
import { type ColumnSpec, type LabeledRange, rangeColumns } from '@/ledger/reports/columns.ts'
import { csvCents, reportCsvRows } from '@/ledger/reports/csv.ts'
import type { ReportRow, ReportSection } from '@/ledger/reports/grouping.ts'
import { trailingMonths } from '@/ledger/reports/multiPeriod.ts'
import { resolvePeriod } from '@/ledger/reports/periods.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents, formatPercent } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Spending [RPT-LED-5, D: OQ-RPT-4]: a period's spending by category as horizontal bars (or a treemap),
// drilling down through the tree. Past › Category Trend [RPT-LED-6]: chosen categories month by month, with each
// one's average. Past › Income vs. Spending [RPT-LED-7]: each month's income and spending, with the net as a line.
// The tables below are the charts' data, and their amounts open the transactions behind them.

export const monthSpans = [12, 24, 36] as const
const monthsLabel = (n: number) => `The last ${n} complete months`

export type SpendingSearch = ReportSearch & { ctg?: string; view?: 'treemap' }
export type CategoryTrendSearch = { months?: number; ids?: string }
export type IncomeVsSpendingSearch = { months?: number }

// ---- Spending by category ----

export function SpendingPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader title="Spending" description="Where the money went in a period. Click a bar to see what’s in it." />
      {file ? <Spending /> : <NoPlensFile />}
    </div>
  )
}

function Spending() {
  const raw = useSearch({ from: '/past/spending' })
  const search = withDefaults(raw)
  const set = useSetSearch<SpendingSearch>()
  const navigate = useNavigate()
  const p = resolvePeriod(search.period, todayIso())
  const ranges: LabeledRange[] = [{ start: p.start, end: p.end, label: p.label }]
  const { expenses } = useIncomeExpense(ranges, search.group)
  const parent = raw.ctg && expenses.rows.some((r) => r.id === raw.ctg) ? raw.ctg : undefined
  const rows = childRows(expenses, parent)
  const path = parent ? rowPath(expenses, parent) : []
  const total = parent ? path.at(-1)!.values[0]! : expenses.totals[0]!
  const title = `Spending ${p.label}${path.length ? `, ${path.map((r) => r.label).join(' › ')}` : ''}`
  const trail = useReportTrail(title)
  const open = (row: ReportRow) => {
    if (row.hasChildren) set({ ctg: row.id })
    else
      void navigate({
        to: '/past/transactions',
        search: drillSearch(row.drill, ranges[0]!, `${row.label}, ${p.label}`, trail),
      })
  }
  const data = rows.map((r) => ({ id: r.id, name: r.label, value: r.values[0]!, row: r }))
  return (
    <ReportTemplate
      label="Spending"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker period={search.period} onChange={(period) => set({ period })} tip={REPORT_TIPS.period} />
          <GroupSelect value={search.group} onChange={(group) => set({ group, ctg: undefined })} />
          <nav aria-label="Chart" className="flex rounded-md border p-0.5">
            {(['bars', 'treemap'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={(v === 'treemap') === (raw.view === 'treemap')}
                onClick={() => set({ view: v === 'treemap' ? 'treemap' : undefined })}
                className={cn(
                  'rounded px-2 py-0.5 text-sm capitalize',
                  (v === 'treemap') === (raw.view === 'treemap') ? 'bg-accent font-medium' : 'text-muted-foreground',
                )}
              >
                {v}
              </button>
            ))}
          </nav>
          <ReportActions
            title={title}
            csvRows={() => [
              ['', 'Amount', 'Share'],
              ...rows.map((r) => [
                r.label,
                csvCents(r.values[0]!),
                total ? `${((r.values[0]! / total) * 100).toFixed(1)}%` : '',
              ]),
              ['Total', csvCents(total), ''],
            ]}
          />
        </>
      }
      chart={
        <div className="flex h-full flex-col gap-1">
          <nav aria-label="Spending level" className="flex flex-wrap items-center gap-1 text-xs">
            <button
              type="button"
              className={cn('hover:underline', !parent && 'font-medium')}
              onClick={() => set({ ctg: undefined })}
            >
              All spending
            </button>
            {path.map((r) => (
              <span key={r.id} className="flex items-center gap-1">
                <ChevronRight className="size-3" aria-hidden />
                <button type="button" className="hover:underline" onClick={() => set({ ctg: r.id })}>
                  {r.label}
                </button>
              </span>
            ))}
          </nav>
          <ReportChart title={`Spending by category, ${p.label}`}>
            <ResponsiveContainer width="100%" height="100%">
              {raw.view === 'treemap' ? (
                <Treemap
                  data={data.map((d) => ({ ...d, fill: seriesColor(d.id) }))}
                  dataKey="value"
                  nameKey="name"
                  isAnimationActive={false}
                  stroke="var(--background)"
                  onClick={(node) => {
                    const row = (node as unknown as { row?: ReportRow }).row
                    if (row) open(row)
                  }}
                >
                  <Tooltip formatter={(v) => formatCents(Number(v))} />
                </Treemap>
              ) : (
                <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--grid-line)" horizontal={false} />
                  <XAxis type="number" tick={AXIS} tickFormatter={centsTick} stroke="var(--grid-line)" />
                  <YAxis type="category" dataKey="name" tick={AXIS} width={140} stroke="var(--grid-line)" />
                  <Tooltip formatter={(v) => formatCents(Number(v))} cursor={{ fill: 'var(--accent)' }} />
                  <Bar
                    dataKey="value"
                    name="Spent"
                    isAnimationActive={false}
                    onClick={(d: { payload?: { row: ReportRow } }) => d.payload && open(d.payload.row)}
                    className="cursor-pointer"
                  >
                    {data.map((d) => (
                      <Cell key={d.id} fill={seriesColor(d.id)} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </ReportChart>
        </div>
      }
      table={
        <DataTable
          caption={title}
          className="max-w-xl"
          columns={['Category', 'Amount', 'Share']}
          rows={[
            ...rows.map((r) => ({
              key: r.id,
              cells: [
                r.hasChildren ? (
                  <button key="l" type="button" className="hover:underline" onClick={() => set({ ctg: r.id })}>
                    {r.label} ›
                  </button>
                ) : (
                  r.label
                ),
                <DrillLink key="a" drill={r.drill} range={ranges[0]!} label={`${r.label}, ${p.label}`} trail={trail}>
                  {formatCents(r.values[0]!)}
                </DrillLink>,
                total ? formatPercent(r.values[0]! / total, 1) : '',
              ],
            })),
            {
              key: 'total',
              total: true,
              testId: 'spending-total',
              cells: ['Total', formatCents(total), total ? '100%' : ''],
            },
          ]}
        />
      }
    />
  )
}

// ---- Category trend ----

export function CategoryTrendPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Category Trend"
        description="Chosen categories month by month, each with its average (the dashed line)."
      />
      {file ? <CategoryTrend /> : <NoPlensFile />}
    </div>
  )
}

function CategoryTrend() {
  const raw = useSearch({ from: '/past/category-trend' })
  const months = raw.months ?? 12
  const set = useSetSearch<CategoryTrendSearch>()
  const ranges = useMemo(() => trailingMonths(months, todayIso()), [months])
  const { income, expenses } = useIncomeExpense(ranges, 'tree')
  const ids = raw.ids?.split(',').filter(Boolean)
  const chosen = trendRows([expenses, income], ids)
  const all = ranges.map((_, i) => i)
  const columns: ColumnSpec[] = [
    ...rangeColumns(ranges.map((r) => r.label)),
    { label: 'Average', source: { average: all } },
  ]
  const section: ReportSection = {
    id: 'trend',
    heading: 'Chosen categories',
    rows: chosen.map((r) => ({ ...r, depth: 0, hasChildren: false })),
    totals: ranges.map((_, i) => chosen.reduce((s, r) => s + r.values[i]!, 0)),
    drill: { acctIds: [...new Set(chosen.flatMap((r) => r.drill.acctIds))] },
  }
  const title = `Category Trend ${ranges[0]!.label} – ${ranges.at(-1)!.label}`
  const trail = useReportTrail(title)
  const average = (r: ReportRow) => Math.round(r.values.reduce((s, v) => s + v, 0) / r.values.length)
  const toggle = (id: string) => {
    const current = chosen.map((r) => r.id)
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    set({ ids: next.join(',') || undefined })
  }
  return (
    <ReportTemplate
      label="Category Trend"
      printTitle={title}
      filters={
        <>
          <SpanSelect
            id="trend-months"
            label="Over"
            tip={REPORT_TIPS.months}
            value={months}
            choices={monthSpans}
            format={monthsLabel}
            onChange={(n) => set({ months: n === 12 ? undefined : n })}
          />
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline">
                Categories ({chosen.length})…
              </Button>
            </PopoverTrigger>
            <PopoverContent className="max-h-96 w-80 overflow-auto p-2" align="start">
              {[expenses, income].map((s) => (
                <fieldset key={s.id} className="mb-2">
                  <legend className="px-1 font-medium text-xs">{s.heading}</legend>
                  {s.rows.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      aria-pressed={chosen.some((c) => c.id === r.id)}
                      onClick={() => toggle(r.id)}
                      className={cn(
                        'block w-full rounded px-1 py-0.5 text-left text-sm hover:bg-accent',
                        chosen.some((c) => c.id === r.id) && 'bg-accent font-medium',
                      )}
                      style={{ paddingLeft: `${r.depth * 0.75 + 0.25}rem` }}
                    >
                      {r.label}
                    </button>
                  ))}
                </fieldset>
              ))}
            </PopoverContent>
          </Popover>
          <ReportActions title={title} csvRows={() => reportCsvRows([section], columns)} />
        </>
      }
      chart={
        <ReportChart title="Category trend" legend={chosen.map((r) => ({ label: r.label, color: seriesColor(r.id) }))}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={ranges.map((m, i) => ({
                label: m.label,
                ...Object.fromEntries(chosen.map((r) => [r.id, r.values[i]])),
              }))}
              margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" minTickGap={16} />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} />
              {chosen.map((r) => (
                <Line
                  key={r.id}
                  dataKey={r.id}
                  name={r.label}
                  stroke={seriesColor(r.id)}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
              {chosen.map((r) => (
                <ReferenceLine key={`avg-${r.id}`} y={average(r)} stroke={seriesColor(r.id)} strokeDasharray="4 3" />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <ReportTable
          caption={title}
          columns={columns}
          ranges={ranges}
          sections={[section]}
          hideZero={false}
          trail={trail}
          linkAccounts={false}
        />
      }
    />
  )
}

// ---- Income vs. spending ----

export function IncomeVsSpendingPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Income vs. Spending"
        description="Each month’s income and spending, with the difference (what was left over) as a line."
      />
      {file ? <IncomeVsSpending /> : <NoPlensFile />}
    </div>
  )
}

function IncomeVsSpending() {
  const raw = useSearch({ from: '/past/income-vs-spending' })
  const months = raw.months ?? 12
  const set = useSetSearch<IncomeVsSpendingSearch>()
  const ranges = useMemo(() => trailingMonths(months, todayIso()), [months])
  const { income, expenses } = useIncomeExpense(ranges, 'tree')
  const points = incomeVsSpending(income, expenses, ranges)
  const title = `Income vs. Spending ${ranges[0]!.label} – ${ranges.at(-1)!.label}`
  const trail = useReportTrail(title)
  const sum = (k: 'income' | 'spending' | 'net') => points.reduce((s, p) => s + p[k], 0)
  return (
    <ReportTemplate
      label="Income vs. Spending"
      printTitle={title}
      filters={
        <>
          <SpanSelect
            id="ivs-months"
            label="Over"
            tip={REPORT_TIPS.months}
            value={months}
            choices={monthSpans}
            format={monthsLabel}
            onChange={(n) => set({ months: n === 12 ? undefined : n })}
          />
          <ReportActions
            title={title}
            csvRows={() => [
              ['Month', 'Income', 'Spending', 'Net'],
              ...points.map((p) => [p.label, csvCents(p.income), csvCents(p.spending), csvCents(p.net)]),
              ['Total', csvCents(sum('income')), csvCents(sum('spending')), csvCents(sum('net'))],
            ]}
          />
        </>
      }
      chart={
        <ReportChart
          title="Income vs. spending by month"
          legend={[
            { label: 'Income', color: roleColors.income, bar: true },
            { label: 'Spending', color: roleColors.spending, bar: true },
            { label: 'Net (income − spending)', color: roleColors.net },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" minTickGap={16} />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} />
              <ReferenceLine y={0} stroke="var(--muted-foreground)" />
              <Bar dataKey="income" name="Income" fill={roleColors.income} isAnimationActive={false} />
              <Bar dataKey="spending" name="Spending" fill={roleColors.spending} isAnimationActive={false} />
              <Line
                dataKey="net"
                name="Net"
                stroke={roleColors.net}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <DataTable
          caption={title}
          className="max-w-2xl"
          columns={['Month', 'Income', 'Spending', 'Net']}
          rows={[
            ...points.map((p, i) => ({
              key: p.label,
              cells: [
                p.label,
                <DrillLink key="i" drill={income.drill} range={ranges[i]!} label={`Income, ${p.label}`} trail={trail}>
                  {formatCents(p.income)}
                </DrillLink>,
                <DrillLink
                  key="s"
                  drill={expenses.drill}
                  range={ranges[i]!}
                  label={`Spending, ${p.label}`}
                  trail={trail}
                >
                  {formatCents(p.spending)}
                </DrillLink>,
                formatCents(p.net),
              ],
            })),
            {
              key: 'total',
              total: true,
              testId: 'ivs-total',
              cells: ['Total', formatCents(sum('income')), formatCents(sum('spending')), formatCents(sum('net'))],
            },
          ]}
        />
      }
    />
  )
}
