import { useMemo } from 'react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChartFrame, compactMoney, fullMoney } from '@/app/components/charts/ChartFrame.tsx'
import { AXIS } from '@/app/components/charts/reportCharts.tsx'
import { useLedger, useRangeTotalsOrEmpty } from '@/app/components/report/useReport.ts'
import {
  type Dollars,
  givingOverLife,
  incomeOverLife,
  lifeNetWorth,
  spendingOverLife,
  taxesOverLife,
} from '@/engine/goals/life.ts'
import { handOffYear, timeline } from '@/engine/goals/report.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import { centsToDollars } from '@/engine/money/index.ts'
import { fanSummary } from '@/engine/recommend/fan.ts'
import { netWorthRanges, netWorthSeries } from '@/ledger/reports/charts.ts'
import { givingSections } from '@/ledger/reports/giving.ts'
import { columnAmounts } from '@/ledger/reports/grouping.ts'
import { recentMonths, yearRanges } from '@/ledger/reports/multiPeriod.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useEffectivePrepared } from '@/state/scenario.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { PageHeader } from '../PageHeader.tsx'
import { useGoalResults } from './useGoalRunner.ts'

// Goals › Whole life [RPT-LIFE-1 to RPT-LIFE-6, FR-RPT-4, FR-RPT-8]: the past from the ledger and the future from the
// plan on one axis. Net worth: the ledger's month ends (as Past › Net Worth shows them) joined to the projected fan
// (the Console's, from the same detail run), with goals and retirement marked. Income, taxes, spending and giving:
// the median path's years, with recorded spending and giving before them. Actuals are drawn solid and as recorded;
// projections follow the real/nominal setting.

const PAST_YEARS = 10

const dollarsLabel = (d: Dollars) => (d === 'real' ? 'today’s $' : 'nominal $')

export function WholeLifePage() {
  const prep = useEffectivePrepared()
  const detail = useGoalResults((s) => s.detail)
  const running = useGoalResults((s) => s.status === 'running')
  const dollars = useSettings((s) => s.dollars)
  const fromPlens = useDocument((s) => s.source === 'plens')
  if (!prep) return null
  const rows = detail?.pctPaths[50]?.rows ?? null
  return (
    <div className="grid max-w-6xl gap-4 p-4">
      <PageHeader
        title="Whole life"
        description={`Past and future on one timeline: recorded amounts as they were, projections in ${dollarsLabel(dollars)} (the display setting).`}
      />
      {fromPlens ? (
        <LifeNetWorth prep={prep} dollars={dollars} />
      ) : (
        <LifeNetWorthPlanOnly prep={prep} dollars={dollars} />
      )}
      {running && !detail && <p className="text-muted-foreground text-sm">Simulating…</p>}
      {rows && (
        <>
          <Stacked
            title={`Income sources over life (${dollarsLabel(dollars)}, median path)`}
            data={incomeOverLife(rows, dollars)}
            keys={[
              ['wages', 'Wages and self-employment', 'var(--series-1)'],
              ['socialSecurity', 'Social Security', 'var(--series-2)'],
              ['other', 'Pensions and other income', 'var(--series-3)'],
              ['required', 'Required distributions', 'var(--series-4)'],
              ['withdrawals', 'Withdrawals', 'var(--series-5)'],
            ]}
          />
          <Stacked
            title={`Taxes over life (${dollarsLabel(dollars)}, median path)`}
            data={taxesOverLife(rows, dollars)}
            keys={[
              ['federal', 'Federal income tax', 'var(--series-1)'],
              ['state', 'State income tax', 'var(--series-2)'],
              ['payroll', 'Payroll and self-employment tax', 'var(--series-3)'],
              ['irmaa', 'IRMAA', 'var(--series-4)'],
            ]}
          />
          <PastAndPlanned prep={prep} dollars={dollars} rows={rows} fromPlens={fromPlens} />
        </>
      )}
    </div>
  )
}

function milestones(prep: Prepared) {
  const hand = handOffYear(prep)
  return {
    retire: hand,
    goals: timeline(prep)
      .filter((t) => t.goal.must)
      .slice(0, 6)
      .map((t) => ({ year: t.start, name: t.goal.name })),
  }
}

/** The projected fan alone, for a plan without a ledger (a household YAML file). */
function LifeNetWorthPlanOnly({ prep, dollars }: { prep: Prepared; dollars: Dollars }) {
  return (
    <NetWorthChart
      prep={prep}
      dollars={dollars}
      past={[]}
      note="This plan has no ledger, so only the projection shows."
    />
  )
}

function LifeNetWorth({ prep, dollars }: { prep: Prepared; dollars: Dollars }) {
  const ledger = useLedger()
  const today = todayIso()
  const months = useMemo(() => recentMonths(PAST_YEARS * 12, today), [today])
  const totals = useRangeTotalsOrEmpty(netWorthRanges(months))
  const past = useMemo(
    () =>
      netWorthSeries(totals, ledger.accounts, months)
        // Year ends and the latest month: a point a year apart, then today.
        .filter((p, i, all) => p.end.slice(5, 7) === '12' || i === all.length - 1)
        .map((p) => ({ end: p.end, netWorth: centsToDollars(p.netWorth) })),
    [totals, ledger.accounts, months],
  )
  return <NetWorthChart prep={prep} dollars={dollars} past={totals.length ? past : []} />
}

function NetWorthChart({
  prep,
  dollars,
  past,
  note,
}: {
  prep: Prepared
  dollars: Dollars
  past: { end: string; netWorth: number }[]
  note?: string
}) {
  const detail = useGoalResults((s) => s.detail)
  const fan = detail ? fanSummary(detail.netWorth, detail.paths, detail.years, prep.baseYear) : []
  const data = lifeNetWorth(past, fan, {
    dollars,
    baseYear: prep.baseYear,
    meanInflation: prep.scenario.assumptions.inflation.mean,
  }).map((p) => ({
    ...p,
    outer: p.p10 === undefined ? undefined : [p.p10, p.p90!],
    inner: p.p25 === undefined ? undefined : [p.p25, p.p75!],
  }))
  const m = milestones(prep)
  return (
    <ChartFrame
      title="Net worth, past and future"
      legend={[
        { label: 'Recorded (ledger)', color: 'var(--chart-1)' },
        { label: 'Projected median', color: 'var(--band-line)', dashed: true },
        { label: '25th–75th', color: 'var(--band-inner)', band: true },
        { label: '10th–90th', color: 'var(--band-outer)', band: true },
      ]}
      table={{
        columns: ['When', 'Recorded', 'p10', 'Median', 'p90'],
        rows: data.map((d) => [
          d.label,
          d.actual === undefined ? '' : fullMoney(d.actual),
          d.p10 === undefined ? '' : fullMoney(d.p10),
          d.p50 === undefined ? '' : fullMoney(d.p50),
          d.p90 === undefined ? '' : fullMoney(d.p90),
        ]),
      }}
      note={note ?? 'Recorded month ends are as entered (nominal); the projection is the Console’s.'}
    >
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={data} margin={{ top: 14, right: 12, bottom: 0, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--grid-line)" />
          <XAxis
            dataKey="x"
            type="number"
            domain={['dataMin', 'dataMax']}
            tickFormatter={(v: number) => String(Math.floor(v))}
            tick={AXIS}
            stroke="var(--grid-line)"
          />
          <YAxis tick={AXIS} tickFormatter={compactMoney} width={56} stroke="var(--grid-line)" />
          <Tooltip
            labelFormatter={(_, p) => String(p?.[0]?.payload?.label ?? '')}
            formatter={(v) =>
              Array.isArray(v) ? v.map((x) => fullMoney(Number(x))).join(' – ') : fullMoney(Number(v))
            }
            contentStyle={{ fontSize: 11 }}
          />
          <Area dataKey="outer" stroke="none" fill="var(--band-outer)" isAnimationActive={false} connectNulls />
          <Area dataKey="inner" stroke="none" fill="var(--band-inner)" isAnimationActive={false} connectNulls />
          <Line
            dataKey="p50"
            stroke="var(--band-line)"
            strokeDasharray="5 3"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
          <Line
            dataKey="actual"
            stroke="var(--chart-1)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
          <ReferenceLine
            x={prep.baseYear}
            stroke="var(--muted-foreground)"
            label={{ value: 'Today', fontSize: 10, position: 'top' }}
          />
          {m.retire !== null && (
            <ReferenceLine
              x={m.retire}
              stroke="var(--chart-2)"
              strokeDasharray="2 2"
              label={{ value: 'Retire', fontSize: 10, position: 'top' }}
            />
          )}
          {m.goals.map((g) => (
            <ReferenceLine key={`${g.name}${g.year}`} x={g.year} stroke="var(--grid-line)" />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

type Key = [string, string, string]

function Stacked({ title, data, keys }: { title: string; data: Record<string, number>[]; keys: Key[] }) {
  const shown = keys.filter(([k]) => data.some((d) => (d[k] ?? 0) > 1))
  return (
    <ChartFrame
      title={title}
      legend={shown.map(([, label, color]) => ({ label, color, band: true }))}
      table={{
        columns: ['Year', ...shown.map(([, l]) => l)],
        rows: data.map((d) => [d.year!, ...shown.map(([k]) => fullMoney(d[k] ?? 0))]),
      }}
    >
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--grid-line)" />
          <XAxis dataKey="year" tick={AXIS} stroke="var(--grid-line)" />
          <YAxis tick={AXIS} tickFormatter={compactMoney} width={56} stroke="var(--grid-line)" />
          <Tooltip formatter={(v) => fullMoney(Number(v))} contentStyle={{ fontSize: 11 }} />
          {shown.map(([k, label, color]) => (
            <Bar key={k} dataKey={k} name={label} stackId="s" fill={color} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

/** Spending and giving over life: recorded years from the ledger, then the plan's [RPT-LIFE-5, RPT-LIFE-6]. */
function PastAndPlanned({
  prep,
  dollars,
  rows,
  fromPlens,
}: {
  prep: Prepared
  dollars: Dollars
  rows: NonNullable<ReturnType<typeof useGoalResults.getState>['detail']>['pctPaths'][50]['rows']
  fromPlens: boolean
}) {
  const ledger = useLedger()
  const today = todayIso()
  const lastPast = Math.min(Number(today.slice(0, 4)), prep.baseYear - 1)
  const ranges = useMemo(() => (fromPlens ? yearRanges(lastPast, PAST_YEARS, today) : []), [fromPlens, lastPast, today])
  const totals = useRangeTotalsOrEmpty(ranges, { byVendor: true })
  const actual = useMemo(() => {
    if (ranges.length === 0 || totals.length === 0) return []
    const plain = columnAmounts(totals, ledger.accounts, ranges.length)
    const type = new Map(ledger.accounts.map((a) => [a.id as string, a.acctType]))
    const giving = givingSections(
      ledger,
      columnAmounts(totals, ledger.accounts, ranges.length, true),
      ranges.length,
    ).total
    return ranges.map((r, i) => {
      let spent = 0
      for (const [id, v] of plain) if (type.get(id) === 'EXPENSE') spent += v[i] ?? 0
      return { year: Number(r.label.slice(0, 4)), spent: centsToDollars(spent), given: centsToDollars(giving[i] ?? 0) }
    })
  }, [ranges, totals, ledger])
  const planned = spendingOverLife(rows, dollars)
  const spending = [
    ...actual.map((a) => ({ year: a.year, recorded: a.spent })),
    ...planned.map((p) => ({ ...p, recorded: undefined })),
  ] as Record<string, number>[]
  const plannedGiving = givingOverLife(prep, rows, dollars)
  const giving = [
    ...actual.map((a) => ({ year: a.year, recorded: a.given })),
    ...plannedGiving.map((g) => ({ year: g.year, planned: g.planned })),
  ] as Record<string, number>[]
  return (
    <>
      <Stacked
        title={`Spending over life (recorded, then ${dollarsLabel(dollars)} on the median path)`}
        data={spending}
        keys={[
          ['recorded', 'Recorded spending', 'var(--chart-1)'],
          ['living', 'Living', 'var(--series-1)'],
          ['housing', 'Housing', 'var(--series-2)'],
          ['debts', 'Debt payments', 'var(--series-3)'],
          ['healthcare', 'Healthcare', 'var(--series-4)'],
          ['goals', 'Goals', 'var(--series-5)'],
        ]}
      />
      <Stacked
        title={`Giving over life (recorded, then planned, ${dollarsLabel(dollars)})`}
        data={giving}
        keys={[
          ['recorded', 'Recorded giving', 'var(--chart-1)'],
          ['planned', 'Planned giving', 'var(--series-2)'],
        ]}
      />
    </>
  )
}
