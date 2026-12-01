import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useBudgetLines, useBudgets, useBudgetView } from '@/app/budget/budgetData.ts'
import { targetOptions } from '@/app/budget/budgetRows.ts'
import { useBudgetTracking } from '@/app/budget/budgetTracking.ts'
import { AXIS, centsTick, ReportChart, roleColors } from '@/app/components/charts/reportCharts.tsx'
import { SelectField } from '@/app/components/fields.tsx'
import { type DataRow, DataTable } from '@/app/components/report/DataTable.tsx'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { varianceClass } from '@/app/theme/tokens.ts'
import { givingByMonth, spendingPace, upcoming } from '@/engine/budget/reports.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { ancestorsOf } from '@/ledger/budget/lines.ts'
import { type Months, sumMonths, zeroMonths } from '@/ledger/budget/rollup.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { ThisYearFrame } from './ThisYearFrame.tsx'

// This Year's budget reports: spending pace [RPT-BUD-9], giving against its target [RPT-BUD-6, FR-BUD-22], and the
// budgeted bills and paychecks coming up [RPT-BUD-10]. Each chart's table below it has the same numbers.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function SpendingPacePage() {
  return (
    <ThisYearFrame
      title="Spending pace"
      description="Spending so far against the budget, month by month through the year."
    >
      {(budget, lines) => <Pace budget={budget} lines={lines} />}
    </ThisYearFrame>
  )
}

function Pace({ budget, lines }: { budget: Budget; lines: readonly BudgetLine[] }) {
  const accounts = useAccounts()
  const categories = useCategories()
  const t = useBudgetTracking(budget, lines)
  const through = Number(t.today.slice(5, 7))
  const pace = useMemo(() => {
    const typeOf = new Map<string, AcctTypeStr>([
      ...accounts.map((a) => [a.id as string, a.acctType] as const),
      ...categories.map((c) => [c.id as string, c.acctType] as const),
    ])
    const budgetM = zeroMonths()
    for (const o of t.occurrences)
      if (typeOf.get((o.acctId ?? o.acctCtgId) as string) === 'EXPENSE') budgetM[o.month - 1]! += o.amount
    const actualM = zeroMonths()
    for (const [id, m] of t.byAccount) {
      if (typeOf.get(id) !== 'EXPENSE') continue
      m.forEach((v, i) => {
        actualM[i]! += v
      })
    }
    return spendingPace(budgetM, actualM, through)
  }, [t, accounts, categories, through])
  const data = MONTHS.map((label, i) => ({ label, budget: pace.budget[i]!, actual: pace.actual[i] ?? null }))
  return (
    <ReportTemplate
      label="Spending pace"
      printTitle={`Spending pace ${t.year}`}
      filters={null}
      chart={
        <ReportChart
          title="Cumulative spending, budget and actual"
          legend={[
            { label: 'Budget', color: 'var(--muted-foreground)', dashed: true },
            { label: 'Actual', color: roleColors.spending },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} />
              <Line
                dataKey="budget"
                name="Budget"
                stroke="var(--muted-foreground)"
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="actual"
                name="Actual"
                stroke={roleColors.spending}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <DataTable
          caption={`Spending pace ${t.year}`}
          className="max-w-2xl"
          columns={['Through', 'Budget', 'Actual', 'Ahead (−) or behind (+)']}
          rows={data.map((d) => {
            const diff = d.actual === null ? null : d.budget - d.actual
            return {
              key: d.label,
              testId: 'pace-row',
              cells: [
                d.label,
                formatCents(d.budget),
                d.actual === null ? '' : formatCents(d.actual),
                diff === null ? (
                  ''
                ) : (
                  <span key="d" className={varianceClass(diff === 0 ? null : diff > 0)}>
                    {formatCents(diff, { plus: true })}
                  </span>
                ),
              ],
            }
          })}
        />
      }
    />
  )
}

export function GivingTargetPage() {
  return (
    <ThisYearFrame
      title="Giving vs. target"
      description="What you’ve given against what the budget sets out to give, by month and by year."
    >
      {(budget, lines) => <Giving budget={budget} lines={lines} />}
    </ThisYearFrame>
  )
}

/** Accounts in the giving planning group, and categories whose accounts all are [FR-BUD-22]. */
function useGivingTargets(): (target: string) => boolean {
  const accounts = useAccounts()
  const categories = useCategories()
  return useMemo(() => {
    const giving = new Set(
      accounts.filter((a) => roleCatalog[a.role as RoleId]?.planningGroup === 'giving').map((a) => a.id as string),
    )
    const tree = { accounts, categories }
    const cats = new Set(
      categories
        .filter((c) => {
          const under = accounts.filter((a) => ancestorsOf({ acctId: a.id }, tree).includes(c.id))
          return under.length > 0 && under.every((a) => giving.has(a.id))
        })
        .map((c) => c.id as string),
    )
    return (t: string) => giving.has(t) || cats.has(t)
  }, [accounts, categories])
}

function Giving({ budget, lines }: { budget: Budget; lines: readonly BudgetLine[] }) {
  const t = useBudgetTracking(budget, lines)
  const isGiving = useGivingTargets()
  const g = useMemo(() => givingByMonth(t.occurrences, t.byAccount, isGiving), [t, isGiving])
  const through = Number(t.today.slice(5, 7))
  const data = MONTHS.map((label, i) => ({ label, target: g.target[i]!, actual: i < through ? g.actual[i]! : null }))
  const sum = (m: Months, n = 12) => m.slice(0, n).reduce((s, v) => s + v, 0)
  const rows: DataRow[] = data.map((d) => ({
    key: d.label,
    testId: 'giving-row',
    cells: [d.label, formatCents(d.target), d.actual === null ? '' : formatCents(d.actual)],
  }))
  rows.push({
    key: 'ytd',
    total: true,
    testId: 'giving-ytd',
    cells: ['Year to date', formatCents(sum(g.target, through)), formatCents(sum(g.actual, through))],
  })
  rows.push({ key: 'year', total: true, testId: 'giving-year', cells: ['Year', formatCents(sum(g.target)), ''] })
  return (
    <ReportTemplate
      label="Giving vs. target"
      printTitle={`Giving vs. target ${t.year}`}
      filters={null}
      chart={
        <ReportChart
          title="Giving by month, target and actual"
          legend={[
            { label: 'Target', color: 'var(--muted-foreground)', bar: true },
            { label: 'Given', color: roleColors.income, bar: true },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} />
              <Bar dataKey="target" name="Target" fill="var(--muted-foreground)" isAnimationActive={false} />
              <Bar dataKey="actual" name="Given" fill={roleColors.income} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <div className="grid max-w-xl gap-4">
          <DataTable caption={`Giving by month ${t.year}`} columns={['Month', 'Target', 'Given']} rows={rows} />
          <GivingByYear isGiving={isGiving} />
        </div>
      }
    />
  )
}

/** Giving by year: each year with a budget, its target against what was given [FR-BUD-22]. */
function GivingByYear({ isGiving }: { isGiving: (t: string) => boolean }) {
  const budgets = useBudgets().filter((b) => b.year <= new Date().getFullYear())
  return (
    <section aria-label="Giving by year" className="grid gap-1">
      <h3 className="font-medium text-sm">By year</h3>
      <DataTable
        caption="Giving by year"
        columns={['Year', 'Target', 'Given']}
        rows={budgets.map((b) => ({
          key: b.id,
          testId: 'giving-by-year',
          cells: [
            String(b.year),
            <YearGiving key="t" budget={b} isGiving={isGiving} which={0} />,
            <YearGiving key="g" budget={b} isGiving={isGiving} which={1} />,
          ],
        }))}
      />
    </section>
  )
}

/** One year's giving target (0) or amount given (1). */
function YearGiving({ budget, isGiving, which }: { budget: Budget; isGiving: (t: string) => boolean; which: 0 | 1 }) {
  const lines = useBudgetLines(budget.id)
  const t = useBudgetTracking(budget, lines)
  const g = givingByMonth(t.occurrences, t.byAccount, isGiving)
  return <>{formatCents(sumMonths(which === 0 ? g.target : g.actual))}</>
}

export type UpcomingSearch = { days?: number }
export const upcomingDays = [14, 28, 56] as const

export function UpcomingPage({ search }: { search: UpcomingSearch }) {
  return (
    <ThisYearFrame title="Upcoming" description="Budgeted bills and paychecks over the next few weeks.">
      {(budget, lines) => <Upcoming budget={budget} lines={lines} days={search.days ?? 14} />}
    </ThisYearFrame>
  )
}

function Upcoming({ budget, lines, days }: { budget: Budget; lines: readonly BudgetLine[]; days: number }) {
  const navigate = useNavigate()
  const accounts = useAccounts()
  const categories = useCategories()
  const t = useBudgetTracking(budget, lines)
  // Into next year when the weeks cross it, from next year's budget.
  const next = useBudgets().find((b) => b.year === budget.year + 1)
  const nextLines = useBudgetLines(next?.id)
  const nextView = useBudgetView(next, nextLines)
  const options = useMemo(
    () => new Map(targetOptions(accounts, categories).map((o) => [o.value, o])),
    [accounts, categories],
  )
  const byId = useMemo(
    () => new Map([...t.lines, ...nextLines.map((l) => ({ ...l, id: l.id as string }))].map((l) => [l.id, l])),
    [t.lines, nextLines],
  )
  const list = upcoming([...t.occurrences, ...(next ? nextView.expanded.occurrences : [])], t.today, days)
  let inTotal = 0
  let outTotal = 0
  const rows: DataRow[] = list.map((o, i) => {
    const target = o.acctId ? `a:${o.acctId}` : `c:${o.acctCtgId}`
    const opt = options.get(target)
    const line = byId.get(o.lineId)
    const income = opt?.acctType === 'INCOME'
    if (income) inTotal += o.amount
    else outTotal += o.amount
    const name = [
      opt?.label.split(' : ').at(-1) ?? 'A deleted account',
      o.part === 'interest' ? 'interest' : line?.description,
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      key: `${o.lineId}-${o.date}-${i}`,
      testId: 'upcoming-row',
      cells: [formatDate(o.date), name, income ? formatCents(o.amount) : '', income ? '' : formatCents(o.amount)],
    }
  })
  rows.push({
    key: 'total',
    total: true,
    testId: 'upcoming-total',
    cells: ['Total', '', formatCents(inTotal), formatCents(outTotal)],
  })
  return (
    <ReportTemplate
      label="Upcoming"
      printTitle={`Upcoming, next ${days} days`}
      filters={
        <SelectField
          label="Over"
          tip="How far ahead to look."
          value={days}
          options={upcomingDays.map((d) => ({ value: d, label: `${d / 7} weeks` }))}
          onChange={(d) => void navigate({ to: '/this-year/upcoming', search: d === 14 ? {} : { days: d } })}
          className="w-32"
        />
      }
      table={
        list.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing budgeted in the next {days} days.</p>
        ) : (
          <DataTable
            caption={`Upcoming, next ${days} days`}
            className="max-w-2xl"
            textColumns={2}
            columns={['Date', 'Line', 'In', 'Out']}
            rows={rows}
          />
        )
      }
    />
  )
}
