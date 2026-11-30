import { Link } from '@tanstack/react-router'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Fragment, type ReactNode, useState } from 'react'
import type { Crumb } from '@/app/shell/Breadcrumbs.tsx'
import { Button } from '@/components/ui/button'
import { type Cell, type ColumnSpec, deriveCells, type LabeledRange } from '@/ledger/reports/columns.ts'
import type { TotalLine } from '@/ledger/reports/csv.ts'
import type { Drill, ReportRow, ReportSection } from '@/ledger/reports/grouping.ts'
import { formatCents, formatPercent } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import { DrillLink } from './DrillLink.tsx'

// A report's table [FR-RPT-1, FR-RPT-5]: sections of grouped rows whose levels expand and collapse, zero rows
// optionally hidden, and every ledger amount a link to the transactions behind it [FR-RPT-3].

export interface TableTotalLine extends TotalLine {
  testId?: string
  /** What the line's amounts are made of, if they can be drilled into. */
  drill?: Drill
}

function CellView({
  cell,
  drill,
  ranges,
  label,
  trail,
  testId,
}: {
  cell: Cell
  drill?: Drill
  ranges: readonly LabeledRange[]
  label: string
  trail: Crumb[]
  testId?: string
}) {
  let body: ReactNode
  if (cell.kind === 'percent') body = cell.value === null ? '—' : formatPercent(cell.value, 1)
  else {
    const range = cell.range === undefined ? undefined : ranges[cell.range]
    body =
      range && drill && drill.acctIds.length > 0 ? (
        <DrillLink drill={drill} range={range} label={`${label}, ${range.label}`} trail={trail}>
          {formatCents(cell.value)}
        </DrillLink>
      ) : (
        formatCents(cell.value)
      )
  }
  return (
    <td className="py-0.5 pl-4 text-right tabular-nums" data-testid={testId}>
      {body}
    </td>
  )
}

export function ReportTable({
  caption,
  columns,
  ranges,
  sections,
  totalLines = [],
  hideZero,
  trail,
  linkAccounts = true,
  renderAfterRow,
}: {
  caption: string
  columns: readonly ColumnSpec[]
  ranges: readonly LabeledRange[]
  sections: readonly ReportSection[]
  totalLines?: readonly TableTotalLine[]
  hideZero: boolean
  trail: Crumb[]
  /** Account names open their registers. */
  linkAccounts?: boolean
  renderAfterRow?: (row: ReportRow) => ReactNode
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setCollapsed((c) => {
      const next = new Set(c)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const groupIds = sections.flatMap((s) => s.rows.filter((r) => r.hasChildren).map((r) => r.id))
  const multi = columns.length > 1

  /** The rows shown: none under a collapsed group, and no zero rows when they're hidden. */
  const visible = (rows: readonly ReportRow[]) => {
    const out: ReportRow[] = []
    let skipBelow = Number.POSITIVE_INFINITY
    for (const r of rows) {
      if (r.depth > skipBelow) continue
      skipBelow = Number.POSITIVE_INFINITY
      if (hideZero && r.values.every((v) => v === 0)) {
        skipBelow = r.depth
        continue
      }
      out.push(r)
      if (collapsed.has(r.id)) skipBelow = r.depth
    }
    return out
  }

  return (
    <div className="flex flex-col gap-1">
      {groupIds.length > 0 && (
        <div className="no-print flex gap-1">
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setCollapsed(new Set())}>
            Expand all
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            onClick={() =>
              setCollapsed(
                new Set(sections.flatMap((s) => s.rows.filter((r) => r.hasChildren && r.depth === 0).map((r) => r.id))),
              )
            }
          >
            Collapse all
          </Button>
        </div>
      )}
      <table className={cn('text-sm', multi ? 'w-full' : 'w-full max-w-2xl')}>
        <caption className="sr-only">{caption}</caption>
        {multi && (
          <thead className="sticky top-0 bg-background text-muted-foreground text-xs">
            <tr className="border-b">
              <th scope="col" className="py-1 text-left font-normal">
                <span className="sr-only">Account</span>
              </th>
              {columns.map((c) => (
                <th key={c.label} scope="col" className="py-1 pl-4 text-right font-normal">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
        )}
        {sections.map((section) => (
          <tbody key={section.id} data-testid={section.id}>
            <tr className="border-b">
              <th scope="colgroup" colSpan={columns.length + 1} className="pt-3 pb-1 text-left font-semibold">
                {section.heading}
              </th>
            </tr>
            {visible(section.rows).map((row) => {
              const acctId = row.kind === 'account' ? row.drill.acctIds[0] : undefined
              return (
                <Fragment key={row.id}>
                  <tr className={cn('border-b border-border/50', row.kind === 'group' && 'font-medium')}>
                    <th
                      scope="row"
                      className={cn('py-0.5 text-left', row.kind === 'group' ? 'font-medium' : 'font-normal')}
                      style={{ paddingLeft: `${row.depth * 1.25 + (row.hasChildren ? 0 : 1.25)}rem` }}
                    >
                      <span className="flex items-center gap-0.5">
                        {row.hasChildren && (
                          <button
                            type="button"
                            className="no-print rounded p-0.5 text-muted-foreground hover:text-foreground"
                            aria-expanded={!collapsed.has(row.id)}
                            aria-label={`${collapsed.has(row.id) ? 'Expand' : 'Collapse'} ${row.label}`}
                            onClick={() => toggle(row.id)}
                          >
                            {collapsed.has(row.id) ? (
                              <ChevronRight className="size-3.5" />
                            ) : (
                              <ChevronDown className="size-3.5" />
                            )}
                          </button>
                        )}
                        {acctId && linkAccounts ? (
                          <Link
                            to="/past/register/$acctId"
                            params={{ acctId }}
                            search={{ trail }}
                            className="hover:underline"
                          >
                            {row.label}
                          </Link>
                        ) : (
                          row.label
                        )}
                      </span>
                    </th>
                    {deriveCells(row.values, columns).map((cell, i) => (
                      <CellView
                        key={columns[i]!.label}
                        cell={cell}
                        drill={row.drill}
                        ranges={ranges}
                        label={row.label}
                        trail={trail}
                      />
                    ))}
                  </tr>
                  {renderAfterRow?.(row)}
                </Fragment>
              )
            })}
            <tr className="font-semibold">
              <th scope="row" className="py-1 pl-2 text-left font-semibold">
                Total {section.heading.toLowerCase()}
              </th>
              {deriveCells(section.totals, columns).map((cell, i) => (
                <CellView
                  key={columns[i]!.label}
                  cell={cell}
                  drill={section.drill}
                  ranges={ranges}
                  label={section.heading}
                  trail={trail}
                  testId={i === 0 ? `${section.id}-total` : undefined}
                />
              ))}
            </tr>
          </tbody>
        ))}
        {totalLines.length > 0 && (
          <tbody>
            {totalLines.map((t) => (
              <tr key={t.label} className="border-t-2 font-semibold">
                <th scope="row" className="py-2 pl-2 text-left font-semibold">
                  {t.label}
                </th>
                {deriveCells(t.values, columns).map((cell, i) => (
                  <CellView
                    key={columns[i]!.label}
                    cell={cell}
                    drill={t.drill}
                    ranges={ranges}
                    label={t.label}
                    trail={trail}
                    testId={i === 0 ? t.testId : undefined}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  )
}
