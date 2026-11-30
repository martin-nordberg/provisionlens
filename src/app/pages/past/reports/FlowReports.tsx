import { useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import { ResponsiveContainer, Sankey, Tooltip } from 'recharts'
import { ReportChart, seriesColor } from '@/app/components/charts/reportCharts.tsx'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { DrillLink } from '@/app/components/report/DrillLink.tsx'
import { useIncomeExpense } from '@/app/components/report/IncomeExpenseReport.tsx'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { GroupSelect } from '@/app/components/report/ReportFilters.tsx'
import { ReportPeriodPicker } from '@/app/components/report/ReportPeriodPicker.tsx'
import { type ReportSearch, withDefaults } from '@/app/components/report/reportSearch.ts'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { useLedger, useRangeTotalsOrEmpty, useReportTrail, useSetSearch } from '@/app/components/report/useReport.ts'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { csvCents } from '@/ledger/reports/csv.ts'
import { growsByRole, investmentChange, moneyFlow } from '@/ledger/reports/flows.ts'
import { columnAmounts } from '@/ledger/reports/grouping.ts'
import { addDays, resolvePeriod } from '@/ledger/reports/periods.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents } from '@/lib/format.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Investment Change [RPT-LED-17, D: OQ-RPT-8]: each investment and property account's change over a period,
// split into contributions, withdrawals and market change. Past › Money Flow [RPT-LED-19, D: OQ-RPT-5]: income
// through to spending groups and saving, top levels only, as a Sankey diagram.

const NONE: never[] = []

export type InvestmentSearch = { period: string }
export type MoneyFlowSearch = Pick<ReportSearch, 'period' | 'group'>

// ---- Investment change ----

export function InvestmentChangePage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Investment Change"
        description="How each investment and property account changed: what you put in, what you took out, and how the market moved it."
      />
      {file ? <InvestmentChange /> : <NoPlensFile />}
    </div>
  )
}

function InvestmentChange() {
  const search = useSearch({ from: '/past/investments' })
  const set = useSetSearch<InvestmentSearch>()
  const ledger = useLedger()
  const p = resolvePeriod(search.period, todayIso())
  const before = addDays(p.start, -1)
  const startTotals = useRangeTotalsOrEmpty([{ start: '', end: before }])
  const growing = useMemo(
    () => ledger.accounts.filter((a) => a.acctType === 'ASSET' && growsByRole(a.role)).map((a) => a.id as string),
    [ledger.accounts],
  )
  const client = getStoreClient()
  const txns =
    useStoreQuery(client, 'reports', 'filterTransactions', { start: p.start, end: p.end, acctIds: growing }).data ??
    NONE
  const firstDates = useStoreQuery(client, 'reports', 'accountFirstDates').data ?? NONE
  const rows = useMemo(() => {
    const start = new Map([...columnAmounts(startTotals, ledger.accounts, 1)].map(([k, v]) => [k, v[0]!]))
    return investmentChange(ledger, txns, start, new Map(firstDates.map((d) => [d.acctId, d.date])))
  }, [ledger, txns, startTotals, firstDates])
  const sum = (k: 'start' | 'opened' | 'contributions' | 'withdrawals' | 'marketChange' | 'end') =>
    rows.reduce((s, r) => s + r[k], 0)
  const opened = rows.some((r) => r.opened !== 0)
  const title = `Investment Change ${p.label}`
  const trail = useReportTrail(title)
  const columns = [
    'Account',
    'Start',
    ...(opened ? ['Opening balances'] : []),
    'Contributions',
    'Withdrawals',
    'Market change',
    'End',
  ]
  return (
    <ReportTemplate
      label="Investment Change"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker period={search.period} onChange={(period) => set({ period })} tip={REPORT_TIPS.period} />
          <span className="text-muted-foreground text-xs">A money-weighted return is coming in a later version.</span>
          <ReportActions
            title={title}
            csvRows={() => [
              ['Account', 'Start', 'Opening balances', 'Contributions', 'Withdrawals', 'Market change', 'End'],
              ...rows.map((r) => [
                r.label,
                ...[r.start, r.opened, r.contributions, r.withdrawals, r.marketChange, r.end].map(csvCents),
              ]),
            ]}
          />
        </>
      }
      table={
        <DataTable
          caption={title}
          className="max-w-4xl"
          columns={columns}
          rows={[
            ...rows.map((r) => ({
              key: r.acctId,
              testId: 'investment-row',
              cells: [
                r.label,
                formatCents(r.start),
                ...(opened ? [formatCents(r.opened)] : []),
                formatCents(r.contributions),
                formatCents(r.withdrawals),
                formatCents(r.marketChange, { plus: true }),
                <DrillLink
                  key="e"
                  drill={{ acctIds: [r.acctId] }}
                  range={{ start: '', end: p.end }}
                  label={`${r.label} through ${p.label}`}
                  trail={trail}
                >
                  {formatCents(r.end)}
                </DrillLink>,
              ],
            })),
            {
              key: 'total',
              total: true,
              testId: 'investment-total',
              cells: [
                'Total',
                formatCents(sum('start')),
                ...(opened ? [formatCents(sum('opened'))] : []),
                formatCents(sum('contributions')),
                formatCents(sum('withdrawals')),
                formatCents(sum('marketChange'), { plus: true }),
                formatCents(sum('end')),
              ],
            },
          ]}
        />
      }
    />
  )
}

// ---- Money flow ----

export function MoneyFlowPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Money Flow"
        description="Where income came from and where it went: spending by group, and what was left to save or pay down debt."
      />
      {file ? <MoneyFlow /> : <NoPlensFile />}
    </div>
  )
}

interface NodeShape {
  x: number
  y: number
  width: number
  height: number
  index: number
  payload: { name: string; side: string; id: string; value?: number }
}

function FlowNodeShape({ x, y, width, height, payload }: NodeShape) {
  const right = payload.side === 'out'
  return (
    <g>
      <rect x={x} y={y} width={width} height={Math.max(height, 1)} fill={seriesColor(payload.id)} />
      <text
        x={right ? x - 6 : x + width + 6}
        y={y + height / 2}
        textAnchor={right ? 'end' : 'start'}
        dominantBaseline="middle"
        fontSize={11}
        fill="var(--foreground)"
      >
        {payload.name}
        {payload.value !== undefined ? ` ${formatCents(payload.value)}` : ''}
      </text>
    </g>
  )
}

function MoneyFlow() {
  const raw = useSearch({ from: '/past/money-flow' })
  const search = withDefaults(raw)
  const set = useSetSearch<MoneyFlowSearch>()
  const p = resolvePeriod(search.period, todayIso())
  const ranges = [{ start: p.start, end: p.end, label: p.label }]
  const { income, expenses } = useIncomeExpense(ranges, search.group)
  const flow = useMemo(() => moneyFlow(income, expenses), [income, expenses])
  const title = `Money Flow ${p.label}`
  const trail = useReportTrail(title)
  const into = flow.links.filter((l) => l.target === 0).map((l) => ({ node: flow.nodes[l.source]!, value: l.value }))
  const out = flow.links.filter((l) => l.source === 0).map((l) => ({ node: flow.nodes[l.target]!, value: l.value }))
  const total = into.reduce((s, l) => s + l.value, 0)
  const tableRows = (items: typeof into, testId: string) => [
    ...items.map(({ node, value }) => ({
      key: node.id,
      cells: [
        node.name,
        node.drill ? (
          <DrillLink key="v" drill={node.drill} range={ranges[0]!} label={`${node.name}, ${p.label}`} trail={trail}>
            {formatCents(value)}
          </DrillLink>
        ) : (
          formatCents(value)
        ),
      ],
    })),
    { key: 'total', total: true, testId, cells: ['Total', formatCents(items.reduce((s, l) => s + l.value, 0))] },
  ]
  return (
    <ReportTemplate
      label="Money Flow"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker period={search.period} onChange={(period) => set({ period })} tip={REPORT_TIPS.period} />
          <GroupSelect
            value={search.group}
            onChange={(group) => set({ group })}
            allowed={['tree', 'role', 'planning']}
          />
          <ReportActions
            title={title}
            csvRows={() => [
              ['From', 'To', 'Amount'],
              ...flow.links.map((l) => [flow.nodes[l.source]!.name, flow.nodes[l.target]!.name, csvCents(l.value)]),
            ]}
          />
        </>
      }
      chart={
        total === 0 ? (
          <p className="text-muted-foreground text-sm">No income or spending in this period.</p>
        ) : (
          <ReportChart title={`Money flow, ${p.label}`}>
            <ResponsiveContainer width="100%" height="100%">
              <Sankey
                data={{
                  nodes: flow.nodes.map((n, i) => ({
                    ...n,
                    value: i === 0 ? total : flow.links.find((l) => l.source === i || l.target === i)?.value,
                  })),
                  links: flow.links,
                }}
                node={(props: unknown) => <FlowNodeShape {...(props as NodeShape)} />}
                nodePadding={12}
                nodeWidth={10}
                margin={{ top: 8, right: 200, bottom: 8, left: 200 }}
                link={{ stroke: 'var(--muted-foreground)', strokeOpacity: 0.25 }}
                iterations={0}
              >
                <Tooltip formatter={(v) => formatCents(Number(v))} />
              </Sankey>
            </ResponsiveContainer>
          </ReportChart>
        )
      }
      table={
        <div className="flex flex-wrap items-start gap-8">
          <DataTable
            caption="Into income"
            className="max-w-sm"
            columns={['From', 'Amount']}
            rows={tableRows(into, 'flow-in')}
          />
          <DataTable
            caption="Out of income"
            className="max-w-sm"
            columns={['To', 'Amount']}
            rows={tableRows(out, 'flow-out')}
          />
        </div>
      }
    />
  )
}
