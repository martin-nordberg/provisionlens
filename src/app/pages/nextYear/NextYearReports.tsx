import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useBudgetLines, useBudgets, useBudgetView } from '@/app/budget/budgetData.ts'
import { useBudgetTracking } from '@/app/budget/budgetTracking.ts'
import { SelectField } from '@/app/components/fields.tsx'
import { type DataRow, DataTable } from '@/app/components/report/DataTable.tsx'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { varianceClass } from '@/app/theme/tokens.ts'
import { actualsByAccountVendor } from '@/engine/budget/actuals.ts'
import { favorable } from '@/engine/budget/forecast.ts'
import { columnsByTree } from '@/engine/budget/reports.ts'
import { acctCtgRootName } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import { budgetableTypes } from '@/ledger/budget/lines.ts'
import { flattenRows, netSign, sumMonths } from '@/ledger/budget/rollup.ts'
import { formatCents } from '@/lib/format.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../home/NoPlensFile.tsx'
import { PageHeader } from '../PageHeader.tsx'
import { type NextYearSearch, nextYears } from './NextYearPage.tsx'

// Next Year's reports: the budget summary, the year by category and month on one printable page [RPT-BUD-4]; and the
// draft against this year's forecast and last year's actuals [RPT-BUD-7].

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const money = (c: number) => formatCents(c).replace(/\.\d\d$/, '')

function Frame({
  title,
  description,
  search,
  to,
  children,
}: {
  title: string
  description: string
  search: NextYearSearch
  to: '/next-year/summary' | '/next-year/compare'
  children: (budget: Budget) => React.ReactNode
}) {
  const file = usePlensFile((s) => s.file)
  const year = search.year ?? nextYears()[0]!
  const navigate = useNavigate()
  const budget = useBudgets().find((b) => b.year === year)
  return (
    <div className="flex h-full flex-col overflow-auto p-4">
      <PageHeader title={title} description={description} />
      {!file ? (
        <NoPlensFile />
      ) : (
        <div className="grid gap-3">
          <SelectField
            label="Year"
            tip="Next year's budget or the year after's."
            value={year}
            options={nextYears().map((y, i) => ({
              value: y,
              label: `${y} ${i === 0 ? '(next year)' : '(the year after)'}`,
            }))}
            onChange={(y) => void navigate({ to, search: { year: y } })}
            className="no-print w-48"
          />
          {budget ? (
            children(budget)
          ) : (
            <p className="text-muted-foreground text-sm">
              There’s no budget for {year} yet. Start one in the budget editor.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export function BudgetSummaryPage({ search }: { search: NextYearSearch }) {
  return (
    <Frame
      title="Budget summary"
      description="The year by category and month, on one printable page."
      search={search}
      to="/next-year/summary"
    >
      {(budget) => <Summary budget={budget} />}
    </Frame>
  )
}

function Summary({ budget }: { budget: Budget }) {
  const lines = useBudgetLines(budget.id)
  const view = useBudgetView(budget, lines)
  const rows: DataRow[] = budgetableTypes.flatMap((type) => {
    const t = view.rollup.types[type]
    if (t.rows.length === 0) return []
    return [
      ...flattenRows(t.rows).map((r) => ({
        key: r.id,
        cells: [
          <span key="n" style={{ paddingLeft: `${r.depth}rem` }}>
            {r.name}
          </span>,
          ...r.months.map(money),
          money(r.total),
        ],
      })),
      {
        key: `total-${type}`,
        total: true,
        testId: `summary-total-${type.toLowerCase()}`,
        cells: [`Total ${acctCtgRootName[type].toLowerCase()}`, ...t.months.map(money), money(t.total)],
      },
    ]
  })
  rows.push({
    key: 'net',
    total: true,
    testId: 'summary-net',
    cells: ['Left over', ...view.rollup.net.map(money), money(sumMonths(view.rollup.net))],
  })
  return (
    <ReportTemplate
      label="Budget summary"
      printTitle={`Budget summary ${budget.year}`}
      filters={null}
      table={
        <DataTable
          caption={`Budget summary ${budget.year}`}
          className="text-xs print:text-[8px]"
          columns={['Account', ...MONTHS, 'Year']}
          rows={rows}
        />
      }
    />
  )
}

export function DraftVsLastYearPage({ search }: { search: NextYearSearch }) {
  return (
    <Frame
      title="Draft vs. last year"
      description="The draft against this year’s forecast and last year’s actuals."
      search={search}
      to="/next-year/compare"
    >
      {(budget) => <DraftCompare draft={budget} />}
    </Frame>
  )
}

function DraftCompare({ draft }: { draft: Budget }) {
  const accounts = useAccounts()
  const categories = useCategories()
  const thisYear = new Date().getFullYear()
  const budgets = useBudgets()
  const current = budgets.find((b) => b.year === thisYear)
  const draftLines = useBudgetLines(draft.id)
  const currentLines = useBudgetLines(current?.id)
  const view = useBudgetView(draft, draftLines)
  const t = useBudgetTracking(current, currentLines)
  const lastRange = useMemo(() => [{ start: `${thisYear - 1}-01-01`, end: `${thisYear - 1}-12-31` }], [thisYear])
  const last = useStoreQuery(getStoreClient(), 'reports', 'rangeTotals', lastRange).data

  const { rows, totals } = useMemo(() => {
    const draftBy = new Map([...view.expanded.byTarget].map(([k, m]) => [k, sumMonths(m)]))
    // This year's forecast: actuals so far where they landed, plus what's still budgeted.
    const forecastBy = new Map([...t.actuals.byTarget].map(([k, m]) => [k, sumMonths(m)]))
    for (const o of t.occurrences) {
      if (o.date <= t.today) continue
      const k = (o.acctId ?? o.acctCtgId) as string
      forecastBy.set(k, (forecastBy.get(k) ?? 0) + o.amount)
    }
    const typeOf = new Map(accounts.map((a) => [a.id as string, a.acctType]))
    const lastBy = new Map(
      actualsByAccountVendor(
        (last ?? []).map((r) => ({ ...r, vndrId: null })),
        typeOf,
      ).map((r) => [r.acctId, sumMonths(r.months)]),
    )
    return columnsByTree([draftBy, forecastBy, lastBy], accounts, categories)
  }, [view, t, last, accounts, categories])

  const net = [0, 0, 0]
  const tableRows: DataRow[] = budgetableTypes.flatMap((type) => {
    const these = rows.filter((r) => r.acctType === type)
    if (these.length === 0) return []
    totals[type].forEach((v, i) => {
      net[i]! += netSign[type] * v
    })
    const cells = (label: React.ReactNode, v: number[]) => {
      const change = v[0]! - v[1]!
      return [
        label,
        formatCents(v[0]!),
        formatCents(v[1]!),
        formatCents(v[2]!),
        <span key="c" className={varianceClass(change === 0 ? null : favorable(type, v[1]!, v[0]!))}>
          {formatCents(change, { plus: true })}
        </span>,
      ]
    }
    return [
      ...these.map((r) => ({
        key: r.id,
        cells: cells(<span style={{ paddingLeft: `${r.depth}rem` }}>{r.name}</span>, r.values),
      })),
      {
        key: `total-${type}`,
        total: true,
        testId: `compare-total-${type.toLowerCase()}`,
        cells: cells(`Total ${acctCtgRootName[type].toLowerCase()}`, totals[type]),
      },
    ]
  })
  tableRows.push({
    key: 'net',
    total: true,
    testId: 'compare-net',
    cells: [
      'Left over',
      formatCents(net[0]!),
      formatCents(net[1]!),
      formatCents(net[2]!),
      formatCents(net[0]! - net[1]!, { plus: true }),
    ],
  })
  return (
    <ReportTemplate
      label="Draft vs. last year"
      printTitle={`Draft ${draft.year} vs. last year`}
      filters={null}
      table={
        <DataTable
          caption={`Draft ${draft.year} vs. last year`}
          className="max-w-4xl"
          columns={[
            'Account',
            `${draft.year} draft`,
            `${thisYear} forecast`,
            `${thisYear - 1} actual`,
            'Draft vs. forecast',
          ]}
          rows={tableRows}
        />
      }
    />
  )
}
