import { useMemo } from 'react'
import { targetOf, targetOptions } from '@/app/budget/budgetRows.ts'
import { useBudgetTracking } from '@/app/budget/budgetTracking.ts'
import { type DataRow, DataTable } from '@/app/components/report/DataTable.tsx'
import { useAccounts, useCategories, useVendors } from '@/app/ledger/ledgerData.ts'
import { varianceClass } from '@/app/theme/tokens.ts'
import { favorable, yearEndForecast } from '@/engine/budget/forecast.ts'
import { acctCtgRootName } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { budgetableTypes } from '@/ledger/budget/lines.ts'
import { netSign } from '@/ledger/budget/rollup.ts'
import { formatCents } from '@/lib/format.ts'
import { ThisYearFrame } from './ThisYearFrame.tsx'

// This Year › Year-end forecast [FR-BUD-18, RPT-BUD-2]: for every line and total, the actuals to date plus the budgeted
// occurrences still to come give a projected year-end, beside the budget. Entries no line claims (“other”) and
// unbudgeted accounts are projected at their actuals so far.

export function ForecastPage() {
  return (
    <ThisYearFrame
      title="Year-end forecast"
      description="Where the year is heading: actuals so far plus what’s still budgeted."
    >
      {(budget, lines) => <Forecast budget={budget} lines={lines} />}
    </ThisYearFrame>
  )
}

interface Row {
  key: string
  label: string
  acctType: AcctTypeStr
  budget: number
  actualToDate: number
  remaining: number
  forecast: number
}

function Forecast({ budget, lines }: { budget: Budget; lines: readonly BudgetLine[] }) {
  const accounts = useAccounts()
  const categories = useCategories()
  const vendors = useVendors()
  const t = useBudgetTracking(budget, lines)
  const rows = useMemo(() => {
    const options = new Map(targetOptions(accounts, categories).map((o) => [o.value, o]))
    const byLine = yearEndForecast(
      t.occurrences,
      (o) => (o.part === 'interest' ? undefined : o.lineId),
      t.actuals.byLine,
      t.today,
    )
    // A loan payment's interest is budgeted on its interest account: forecast it there.
    const interest = yearEndForecast(
      t.occurrences,
      (o) => (o.part === 'interest' ? o.acctId : undefined),
      new Map(
        [...t.actuals.byTarget].filter(([k]) => t.occurrences.some((o) => o.part === 'interest' && o.acctId === k)),
      ),
      t.today,
    )
    const out: Row[] = []
    for (const l of t.lines) {
      const f = byLine.get(l.id) ?? { budget: 0, actualToDate: 0, remaining: 0, forecast: 0 }
      const o = options.get(targetOf(l))
      const vendor = l.vndrId ? vendors.find((v) => v.id === l.vndrId)?.name : undefined
      out.push({
        key: l.id,
        label: [o?.label ?? 'A deleted account', vendor, l.description].filter(Boolean).join(' · '),
        acctType: o?.acctType ?? 'EXPENSE',
        ...f,
      })
    }
    const acctLabel = (id: string) => options.get(`a:${id}`)?.label ?? id
    for (const [id, f] of interest)
      out.push({ key: `interest-${id}`, label: `${acctLabel(id)} · interest`, acctType: 'EXPENSE', ...f })
    for (const [target, m] of t.actuals.other) {
      const o = options.get(target.startsWith('actg') ? `c:${target}` : `a:${target}`)
      const actual = m.reduce((s, v) => s + v, 0)
      out.push({
        key: `other-${target}`,
        label: `${o?.label ?? target} · other`,
        acctType: o?.acctType ?? 'EXPENSE',
        budget: 0,
        actualToDate: actual,
        remaining: 0,
        forecast: actual,
      })
    }
    for (const [id, m] of t.actuals.unbudgeted) {
      const actual = m.reduce((s, v) => s + v, 0)
      const type = accounts.find((a) => a.id === id)?.acctType ?? 'EXPENSE'
      out.push({
        key: `unbudgeted-${id}`,
        label: `${acctLabel(id)} · unbudgeted`,
        acctType: type,
        budget: 0,
        actualToDate: actual,
        remaining: 0,
        forecast: actual,
      })
    }
    return out
  }, [t, accounts, categories, vendors])

  const net = { budget: 0, forecast: 0 }
  const tableRows: DataRow[] = budgetableTypes.flatMap((type) => {
    const these = rows.filter((r) => r.acctType === type).sort((a, b) => a.label.localeCompare(b.label))
    if (these.length === 0) return []
    const tot = these.reduce(
      (s, r) => ({
        budget: s.budget + r.budget,
        actualToDate: s.actualToDate + r.actualToDate,
        remaining: s.remaining + r.remaining,
        forecast: s.forecast + r.forecast,
      }),
      { budget: 0, actualToDate: 0, remaining: 0, forecast: 0 },
    )
    net.budget += netSign[type] * tot.budget
    net.forecast += netSign[type] * tot.forecast
    const cells = (r: Omit<Row, 'key' | 'label' | 'acctType'>, label: string) => {
      const diff = r.forecast - r.budget
      return [
        label,
        formatCents(r.budget),
        formatCents(r.actualToDate),
        formatCents(r.remaining),
        formatCents(r.forecast),
        <span key="d" className={varianceClass(diff === 0 ? null : favorable(type, r.budget, r.forecast))}>
          {formatCents(diff, { plus: true })}
        </span>,
      ]
    }
    return [
      ...these.map((r) => ({ key: r.key, testId: 'forecast-row', cells: cells(r, r.label) })),
      {
        key: `total-${type}`,
        total: true,
        testId: `forecast-total-${type.toLowerCase()}`,
        cells: cells(tot, `Total ${acctCtgRootName[type].toLowerCase()}`),
      },
    ]
  })
  const netDiff = net.forecast - net.budget
  tableRows.push({
    key: 'net',
    total: true,
    testId: 'forecast-net',
    cells: [
      'Left over',
      formatCents(net.budget),
      '',
      '',
      formatCents(net.forecast),
      <span key="d" className={varianceClass(netDiff === 0 ? null : netDiff > 0)}>
        {formatCents(netDiff, { plus: true })}
      </span>,
    ],
  })
  return (
    <section aria-label="Year-end forecast table" className="overflow-auto">
      <DataTable
        caption={`Year-end forecast ${t.year}`}
        className="max-w-5xl"
        columns={['Line', 'Budget', 'Actual so far', 'Still budgeted', 'Forecast', 'Forecast vs. budget']}
        rows={tableRows}
      />
    </section>
  )
}
