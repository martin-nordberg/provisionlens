import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { type BudgetVersion, useBudgetTracking } from '@/app/budget/budgetTracking.ts'
import { AXIS, centsTick, ReportChart, roleColors } from '@/app/components/charts/reportCharts.tsx'
import { SelectField } from '@/app/components/fields.tsx'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { DrillLink } from '@/app/components/report/DrillLink.tsx'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { varianceClass } from '@/app/theme/tokens.ts'
import { monthRanges } from '@/engine/budget/actuals.ts'
import { compareByTree, periodMonths, sumOccurrences, sumPeriod, type TrackPeriod } from '@/engine/budget/forecast.ts'
import { acctCtgRootName } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { ancestorsOf, budgetableTypes } from '@/ledger/budget/lines.ts'
import { formatCents } from '@/lib/format.ts'
import { ThisYearFrame } from './ThisYearFrame.tsx'

// This Year › Budget vs. actual [FR-BUD-17, RPT-BUD-1, RPT-BUD-5]: the budget against actuals for a month, a quarter,
// the year to date or the full year, at any level of the category tree, with the variance in dollars and percent,
// colored by direction (spending under budget and income over budget are favorable). Compared with the current
// budget or the original version [FR-BUD-15]. Accounts with actuals but no line are listed as unbudgeted.

export type BudgetVsActualSearch = { period?: string; version?: 'original'; level?: number }

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export const periodChoices = [
  { value: 'ytd', label: 'Year to date' },
  { value: 'year', label: 'Full year' },
  ...[1, 2, 3, 4].map((q) => ({ value: `q${q}`, label: `Quarter ${q}` })),
  ...MONTHS.map((m, i) => ({ value: String(i + 1).padStart(2, '0'), label: m })),
]

export function parsePeriod(value: string | undefined): TrackPeriod {
  if (value === 'year') return { kind: 'year' }
  if (value && /^q[1-4]$/.test(value)) return { kind: 'quarter', quarter: Number(value[1]) - 1 }
  if (value && /^(0[1-9]|1[0-2])$/.test(value)) return { kind: 'month', month: Number(value) - 1 }
  return { kind: 'ytd' }
}

export function BudgetVsActualPage({ search }: { search: BudgetVsActualSearch }) {
  return (
    <ThisYearFrame title="Budget vs. actual" description="This year’s budget against what has happened, by category.">
      {(budget, lines) => <Report budget={budget} lines={lines} search={search} />}
    </ThisYearFrame>
  )
}

function Report({
  budget,
  lines,
  search,
}: {
  budget: Budget
  lines: readonly BudgetLine[]
  search: BudgetVsActualSearch
}) {
  const navigate = useNavigate()
  const accounts = useAccounts()
  const categories = useCategories()
  const version: BudgetVersion = search.version === 'original' && budget.original ? 'original' : 'current'
  const t = useBudgetTracking(budget, lines, version)
  const periodValue = search.period ?? 'ytd'
  const period = useMemo(() => periodMonths(parsePeriod(periodValue), t.today), [periodValue, t.today])
  const level = search.level
  const set = (patch: Partial<BudgetVsActualSearch>) =>
    void navigate({ to: '/this-year', search: (s: BudgetVsActualSearch) => ({ ...s, ...patch }) })

  const compared = useMemo(() => {
    const budgetBy = sumOccurrences(t.occurrences, (o) => o.acctId ?? o.acctCtgId, period)
    const actualBy = new Map([...t.actuals.byTarget].map(([k, v]) => [k, sumPeriod(v, period)]))
    return compareByTree(budgetBy, actualBy, accounts, categories)
  }, [t, period, accounts, categories])

  const months = [...period.months]
  const ranges = monthRanges(t.year)
  const range = { start: ranges[Math.min(...months)]!.start, end: period.through ?? ranges[Math.max(...months)]!.end }
  const periodLabel = periodChoices.find((c) => c.value === periodValue)?.label ?? ''
  const title = `Budget vs. actual, ${periodLabel.toLowerCase()} ${t.year}`
  const query = new URLSearchParams(
    Object.entries(search).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
  ).toString()
  const trail = [{ label: 'Budget vs. actual', href: `/this-year${query ? `?${query}` : ''}` }]
  const accountsUnder = (id: string, kind: 'account' | 'category') =>
    kind === 'account'
      ? [id]
      : accounts
          .filter((a) => ancestorsOf({ acctId: a.id }, { accounts, categories }).includes(id))
          .map((a) => a.id as string)

  const rows = compared.rows.filter(
    (r) => budgetableTypes.includes(r.acctType) && (level === undefined || r.depth <= level),
  )
  const tableRows = budgetableTypes.flatMap((type) => {
    const these = rows.filter((r) => r.acctType === type)
    const tot = compared.totals[type]
    if (these.length === 0 && tot.budget === 0 && tot.actual === 0) return []
    const variance = tot.actual - tot.budget
    const fav = type === 'EXPENSE' ? variance <= 0 : variance >= 0
    return [
      ...these.map((r) => ({
        key: r.id,
        cells: [
          <span key="n" style={{ paddingLeft: `${r.depth}rem` }}>
            {r.name}
          </span>,
          formatCents(r.budget),
          <DrillLink
            key="a"
            drill={{ acctIds: accountsUnder(r.id, r.kind) }}
            range={range}
            label={`${r.name}, ${periodLabel.toLowerCase()} ${t.year}`}
            trail={trail}
          >
            {formatCents(r.actual)}
          </DrillLink>,
          <span key="v" className={varianceClass(r.variance === 0 ? null : r.favorable)}>
            {formatCents(r.variance, { plus: true })}
          </span>,
          <span key="p" className={varianceClass(r.variance === 0 ? null : r.favorable)}>
            {r.pct === undefined ? '' : `${r.pct > 0 ? '+' : ''}${Math.round(r.pct * 1000) / 10}%`}
          </span>,
        ],
      })),
      {
        key: `total-${type}`,
        total: true,
        testId: `bva-total-${type.toLowerCase()}`,
        cells: [
          `Total ${acctCtgRootName[type].toLowerCase()}`,
          formatCents(tot.budget),
          formatCents(tot.actual),
          <span key="v" className={varianceClass(variance === 0 ? null : fav)}>
            {formatCents(variance, { plus: true })}
          </span>,
          tot.budget === 0
            ? ''
            : `${variance > 0 ? '+' : ''}${Math.round((variance / Math.abs(tot.budget)) * 1000) / 10}%`,
        ],
      },
    ]
  })

  const chartData = compared.rows
    .filter((r) => r.acctType === 'EXPENSE' && r.depth === 0)
    .map((r) => ({ label: r.name, budget: r.budget, actual: r.actual }))
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? id
  const unbudgeted = [...t.actuals.unbudgeted]
    .map(([id, m]) => ({ id, amount: sumPeriod(m, period) }))
    .filter((u) => u.amount !== 0)
    .sort((a, b) => b.amount - a.amount)

  return (
    <ReportTemplate
      label="Budget vs. actual"
      printTitle={title}
      filters={
        <>
          <SelectField
            label="Period"
            tip="A month, a quarter, the year to date or the full year. The year to date counts budgeted amounts through today."
            value={periodValue}
            options={periodChoices}
            onChange={(v) => set({ period: v === 'ytd' ? undefined : v })}
            className="w-40"
          />
          <SelectField
            label="Compare with"
            tip="The budget as it is now, or the original version kept when the budget became active."
            value={version}
            options={[
              { value: 'current', label: 'Current budget' },
              ...(budget.original ? [{ value: 'original', label: 'Original budget' }] : []),
            ]}
            onChange={(v) => set({ version: v === 'original' ? 'original' : undefined })}
            className="w-40"
          />
          <SelectField
            label="Level"
            tip="How deep into the category tree to show: every account, or only the top categories."
            value={level ?? -1}
            options={[
              { value: -1, label: 'Every level' },
              { value: 0, label: 'Top categories' },
              { value: 1, label: 'Two levels' },
            ]}
            onChange={(v) => set({ level: v === -1 ? undefined : v })}
            className="w-36"
          />
        </>
      }
      chart={
        chartData.length > 0 ? (
          <ReportChart
            title={`Spending by top category, budget and actual, ${periodLabel.toLowerCase()}`}
            legend={[
              { label: 'Budget', color: 'var(--muted-foreground)', bar: true },
              { label: 'Actual', color: roleColors.spending, bar: true },
            ]}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--grid-line)" vertical={false} />
                <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" interval={0} />
                <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
                <Tooltip formatter={(v) => formatCents(Number(v))} />
                <Bar dataKey="budget" name="Budget" fill="var(--muted-foreground)" isAnimationActive={false} />
                <Bar dataKey="actual" name="Actual" fill={roleColors.spending} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </ReportChart>
        ) : undefined
      }
      table={
        <div className="grid gap-4">
          <DataTable
            caption={title}
            className="max-w-3xl"
            columns={['Account', 'Budget', 'Actual', 'Variance', '%']}
            rows={tableRows}
          />
          <section aria-label="Unbudgeted" className="grid max-w-3xl gap-1">
            <h3 className="font-medium text-sm">Unbudgeted</h3>
            {unbudgeted.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                Every account with activity in this period has a budget line.
              </p>
            ) : (
              <DataTable
                caption={`Unbudgeted, ${periodLabel.toLowerCase()} ${t.year}`}
                columns={['Account', 'Actual']}
                rows={unbudgeted.map((u) => ({
                  key: u.id,
                  testId: 'unbudgeted-row',
                  cells: [
                    name(u.id),
                    <DrillLink
                      key="a"
                      drill={{ acctIds: [u.id] }}
                      range={range}
                      label={`${name(u.id)}, ${periodLabel.toLowerCase()} ${t.year}`}
                      trail={trail}
                    >
                      {formatCents(u.amount)}
                    </DrillLink>,
                  ],
                }))}
              />
            )}
          </section>
        </div>
      }
    />
  )
}
