import { Link, useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AXIS, centsTick, ReportChart, roleColors } from '@/app/components/charts/reportCharts.tsx'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { DrillLink } from '@/app/components/report/DrillLink.tsx'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { SpanSelect } from '@/app/components/report/SpanSelect.tsx'
import { useLedger, useRangeTotalsOrEmpty, useReportTrail, useSetSearch } from '@/app/components/report/useReport.ts'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import type { AcctId } from '@/ledger/accounts/AcctId.ts'
import { accountBalanceSeries, assertionMarks, netWorthRanges, netWorthSeries } from '@/ledger/reports/charts.ts'
import { csvCents } from '@/ledger/reports/csv.ts'
import { recentMonths } from '@/ledger/reports/multiPeriod.ts'
import { buildRegisterLines } from '@/ledger/transactions/register.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Net Worth [RPT-LED-3]: month-end assets and liabilities stacked, with net worth as a line. Past › Balance
// History [RPT-LED-4]: one account's month-end balance, with its balance checks marked as agreeing or not. The
// tables below are the charts' data.

const NONE: never[] = []
export const yearSpans = [1, 3, 5, 10] as const
const yearsLabel = (n: number) => (n === 1 ? 'The last 12 months' : `The last ${n} years`)

export type NetWorthSearch = { years?: number }
export type BalanceHistorySearch = { acct?: string; years?: number }

export function NetWorthPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Net Worth"
        description="What you own and what you owe at the end of each month, and the difference: your net worth."
      />
      {file ? <NetWorth /> : <NoPlensFile />}
    </div>
  )
}

function NetWorth() {
  const raw = useSearch({ from: '/past/net-worth' })
  const years = raw.years ?? 3
  const set = useSetSearch<NetWorthSearch>()
  const ledger = useLedger()
  const months = useMemo(() => recentMonths(years * 12, todayIso()), [years])
  const totals = useRangeTotalsOrEmpty(netWorthRanges(months))
  const series = useMemo(() => netWorthSeries(totals, ledger.accounts, months), [totals, ledger.accounts, months])
  const title = `Net Worth, ${yearsLabel(years).replace(/^The l/, 'l')}`
  const latest = series.at(-1)
  return (
    <ReportTemplate
      label="Net Worth"
      printTitle={title}
      filters={
        <>
          <SpanSelect
            id="net-worth-years"
            label="Over"
            tip={REPORT_TIPS.span}
            value={years}
            choices={yearSpans}
            format={yearsLabel}
            onChange={(n) => set({ years: n === 3 ? undefined : n })}
          />
          {latest && (
            <span className="text-sm">
              Net worth now <strong data-testid="net-worth-latest">{formatCents(latest.netWorth)}</strong>
            </span>
          )}
          <ReportActions
            title={title}
            csvRows={() => [
              ['Month end', 'Assets', 'Liabilities', 'Net worth'],
              ...series.map((p) => [p.end, csvCents(p.assets), csvCents(p.liabilities), csvCents(p.netWorth)]),
            ]}
          />
        </>
      }
      chart={
        <ReportChart
          title="Net worth over time"
          legend={[
            { label: 'Assets', color: roleColors.assets, bar: true },
            { label: 'Liabilities (below zero)', color: roleColors.liabilities, bar: true },
            { label: 'Net worth', color: roleColors.net },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={series.map((p) => ({ ...p, liabilities: -p.liabilities }))}
              stackOffset="sign"
              margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" minTickGap={24} />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} />
              <Bar dataKey="assets" name="Assets" stackId="s" fill={roleColors.assets} isAnimationActive={false} />
              <Bar
                dataKey="liabilities"
                name="Liabilities"
                stackId="s"
                fill={roleColors.liabilities}
                isAnimationActive={false}
              />
              <Line
                dataKey="netWorth"
                name="Net worth"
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
          columns={['Month end', 'Assets', 'Liabilities', 'Net worth']}
          rows={[...series].reverse().map((p) => ({
            key: p.end,
            cells: [
              <Link
                key="m"
                to="/past/balance-sheet"
                search={{ period: p.end.slice(0, 7) }}
                className="hover:underline"
                title="Open the balance sheet at this date"
              >
                {formatDate(p.end)}
              </Link>,
              formatCents(p.assets),
              formatCents(p.liabilities),
              formatCents(p.netWorth),
            ],
          }))}
        />
      }
    />
  )
}

export function BalanceHistoryPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Balance History"
        description="An account’s balance at the end of each month, by posted date, with its balance checks marked."
      />
      {file ? <BalanceHistory /> : <NoPlensFile />}
    </div>
  )
}

function BalanceHistory() {
  const raw = useSearch({ from: '/past/balance-history' })
  const years = raw.years ?? 3
  const set = useSetSearch<BalanceHistorySearch>()
  const ledger = useLedger()
  const options = useMemo(
    () =>
      ledger.accounts
        .filter((a) => a.acctType === 'ASSET' || a.acctType === 'LIABILITY')
        .map((a) => ({ a, path: accountCategoryPath(a, ledger.categories) }))
        .sort((x, y) => x.a.acctType.localeCompare(y.a.acctType) || x.path.localeCompare(y.path)),
    [ledger],
  )
  const account = options.find((o) => o.a.id === raw.acct)?.a ?? options.find((o) => o.a.isPrimary)?.a ?? options[0]?.a
  const months = useMemo(() => recentMonths(years * 12, todayIso()), [years])
  const client = getStoreClient()
  const totals = useRangeTotalsOrEmpty(netWorthRanges(months))
  const txns =
    useStoreQuery(client, 'transactions', 'findTransactionsByAccount', (account?.id ?? '') as AcctId).data ?? NONE
  const assertions =
    useStoreQuery(client, 'balanceAssertions', 'findBalanceAssertionsByAccount', (account?.id ?? '') as AcctId).data ??
    NONE
  const points = useMemo(
    () => (account ? accountBalanceSeries(totals, account, months) : []),
    [totals, account, months],
  )
  const marks = useMemo(() => {
    if (!account) return []
    const lines = buildRegisterLines(txns, ledger.accounts, ledger.vendors, account.id, account.acctType)
    return assertionMarks(lines, assertions, months[0]!.start, months.at(-1)!.end)
  }, [txns, assertions, ledger, account, months])
  const name = account ? accountCategoryPath(account, ledger.categories) : ''
  const title = `Balance History ${name}`
  const trail = useReportTrail(title)
  if (!account) return <p className="text-muted-foreground text-sm">There are no asset or liability accounts yet.</p>
  const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
  return (
    <ReportTemplate
      label="Balance History"
      printTitle={`${title}, ${yearsLabel(years).toLowerCase()}`}
      filters={
        <>
          <div className="flex items-center gap-1">
            <TipLabel htmlFor="history-account" tip={REPORT_TIPS.account}>
              Account
            </TipLabel>
            <select
              id="history-account"
              className="h-8 max-w-72 rounded-md border bg-background px-2 text-sm"
              value={account.id}
              onChange={(e) => set({ acct: e.target.value })}
            >
              {options.map((o) => (
                <option key={o.a.id} value={o.a.id}>
                  {o.a.acctType === 'LIABILITY' ? 'Liabilities' : 'Assets'} : {o.path}
                </option>
              ))}
            </select>
          </div>
          <SpanSelect
            id="history-years"
            label="Over"
            tip={REPORT_TIPS.span}
            value={years}
            choices={yearSpans}
            format={yearsLabel}
            onChange={(n) => set({ years: n === 3 ? undefined : n })}
          />
          <ReportActions
            title={title}
            csvRows={() => [
              ['Month end', 'Balance'],
              ...points.map((p) => [p.end, csvCents(p.balance)]),
              [],
              ['Balance check', 'Statement', 'Register', 'Agrees'],
              ...marks.map((m) => [m.date, csvCents(m.stated), csvCents(m.balance), m.matches ? 'yes' : 'no']),
            ]}
          />
        </>
      }
      chart={
        <ReportChart
          title="Balance history"
          legend={[
            { label: 'Balance', color: 'var(--series-1)' },
            { label: 'Balance check agrees', color: 'var(--on-track)', bar: true },
            { label: 'Balance check differs', color: 'var(--off-track)', bar: true },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={points.map((p) => ({ t: t(p.end), balance: p.balance, label: p.label }))}
              margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={[t(months[0]!.start), t(months.at(-1)!.end)]}
                tickFormatter={(v: number) => new Date(v).toISOString().slice(0, 7)}
                tick={AXIS}
                stroke="var(--grid-line)"
                minTickGap={24}
              />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip
                labelFormatter={(v) => formatDate(new Date(Number(v)).toISOString().slice(0, 10))}
                formatter={(v) => formatCents(Number(v))}
              />
              <Line
                dataKey="balance"
                name="Balance"
                stroke="var(--series-1)"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              {marks.map((m) => (
                <ReferenceDot
                  key={m.date}
                  x={t(m.date)}
                  y={m.stated}
                  r={5}
                  fill={m.matches ? 'var(--on-track)' : 'var(--off-track)'}
                  stroke="var(--background)"
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <div className="flex flex-wrap items-start gap-8">
          <DataTable
            caption="Month-end balances"
            className="max-w-sm"
            columns={['Month end', 'Balance']}
            rows={[...points].reverse().map((p) => ({
              key: p.end,
              cells: [
                formatDate(p.end),
                <DrillLink
                  key="b"
                  drill={{ acctIds: [account.id] }}
                  range={{ start: '', end: p.end }}
                  label={`${name} through ${formatDate(p.end)}`}
                  trail={trail}
                >
                  {formatCents(p.balance)}
                </DrillLink>,
              ],
            }))}
          />
          <DataTable
            caption="Balance checks"
            className="max-w-lg"
            columns={['Balance check', 'Statement', 'Register', 'Status']}
            textColumns={1}
            rows={
              marks.length === 0
                ? [{ key: 'none', cells: ['None in this span', '', '', ''] }]
                : [...marks].reverse().map((m) => ({
                    key: m.date,
                    testId: 'balance-check',
                    cells: [
                      formatDate(m.date),
                      formatCents(m.stated),
                      formatCents(m.balance),
                      m.matches ? 'Agrees' : `Out by ${formatCents(Math.abs(m.stated - m.balance))}`,
                    ],
                  }))
            }
          />
        </div>
      }
    />
  )
}
