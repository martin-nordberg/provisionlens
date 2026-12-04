import type { BudgetView } from '@/app/budget/budgetData.ts'
import { targetOf } from '@/app/budget/budgetRows.ts'
import { HEAD_ROW, ROW, TABLE, TOTAL_ROW, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { centsToDollars } from '@/engine/money/index.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { sumMonths } from '@/ledger/budget/rollup.ts'
import type { Vendor } from '@/ledger/vendors/Vendor.ts'
import { formatCents, formatDollars } from '@/lib/format.ts'
import { cn } from '@/lib/utils'

// Checks while editing [FR-BUD-14, D: OQ-BUD-1]: income less spending, saving and principal, live for each month
// and the year; a month that comes up short is flagged, and so is money left unassigned at the year's end. Lines on
// accounts, categories or vendors that no longer exist are flagged too.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const money = (cents: number) => formatDollars(centsToDollars(cents), { compact: true })

export function BudgetChecks({
  view,
  lines,
  live,
  vendors,
}: {
  view: BudgetView
  lines: readonly BudgetLine[]
  live: ReadonlySet<string>
  vendors: readonly Vendor[]
}) {
  const t = view.rollup.types
  const rows: [string, number[]][] = [
    ['Income', t.INCOME.months],
    ['Spending', t.EXPENSE.months],
    ['Saving', t.ASSET.months],
    ['Principal', t.LIABILITY.months],
  ]
  const net = view.rollup.net
  const year = sumMonths(net)
  const short = MONTHS.filter((_, i) => (net[i] ?? 0) < 0)
  const orphans = lines.filter(
    (l) => !live.has(targetOf(l)) || (l.vndrId !== undefined && !vendors.some((v) => v.id === l.vndrId)),
  )
  return (
    <section aria-label="Budget checks" className="grid gap-2">
      <div role="status" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <span>
          Left over for the year:{' '}
          <strong data-testid="budget-net" className={cn('tabular-nums', year < 0 && 'text-destructive')}>
            {formatCents(year)}
          </strong>
        </span>
        {year > 0 && (
          <span className="text-muted-foreground">
            {formatCents(year)} isn’t assigned yet: give it to saving, a goal or a line, or leave it as a cushion.
          </span>
        )}
        {year < 0 && <span className="text-destructive">The year is short by {formatCents(-year)}.</span>}
        {short.length > 0 && (
          <span className="text-destructive" data-testid="budget-short">
            Short in {short.join(', ')}.
          </span>
        )}
        {orphans.length > 0 && (
          <span className="text-destructive">
            {orphans.length} line{orphans.length > 1 ? 's are' : ' is'} on an account, category or vendor that no longer
            exists.
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table aria-label="Left over by month" className={cn(TABLE.compact, 'w-full')}>
          <thead>
            <tr className={HEAD_ROW}>
              <th className={thClass('compact')}>Line</th>
              {MONTHS.map((m) => (
                <th key={m} className={thClass('compact', true)}>
                  {m}
                </th>
              ))}
              <th className={thClass('compact', true)}>Year</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, months]) => (
              <tr key={label} className={ROW.compact}>
                <th className={cn(tdClass('compact'), 'font-normal')}>{label}</th>
                {months.map((v, i) => (
                  <td key={MONTHS[i]} className={tdClass('compact', true)}>
                    {money(v)}
                  </td>
                ))}
                <td className={tdClass('compact', true)}>{money(sumMonths(months))}</td>
              </tr>
            ))}
            <tr className={TOTAL_ROW}>
              <th className={tdClass('compact')}>Left over</th>
              {net.map((v, i) => (
                <td key={MONTHS[i]} className={cn(tdClass('compact', true), v < 0 && 'text-destructive')}>
                  {money(v)}
                </td>
              ))}
              <td className={cn(tdClass('compact', true), year < 0 && 'text-destructive')}>{money(year)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
