import type { BudgetView } from '@/app/budget/budgetData.ts'
import { centsToDollars } from '@/engine/money/index.ts'
import { acctCtgRootName } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { budgetableTypes } from '@/ledger/budget/lines.ts'
import { flattenRows } from '@/ledger/budget/rollup.ts'
import { formatDollars } from '@/lib/format.ts'
import { cn } from '@/lib/utils'

// The budget rolled up by the category tree [FR-BUD-4]: category subtotals and type totals by month.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const money = (cents: number) => formatDollars(centsToDollars(cents), { compact: true })

export function CategorySummary({ view }: { view: BudgetView }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">By category</summary>
      <table aria-label="Budget by category" className="mt-2 w-full text-right tabular-nums">
        <thead className="text-muted-foreground">
          <tr>
            <th className="text-left font-normal" />
            {MONTHS.map((m) => (
              <th key={m} className="px-1 font-normal">
                {m}
              </th>
            ))}
            <th className="px-1 font-normal">Year</th>
          </tr>
        </thead>
        <tbody>
          {budgetableTypes.flatMap((type) => {
            const t = view.rollup.types[type]
            if (t.rows.length === 0) return []
            return [
              ...flattenRows(t.rows).map((r) => (
                <tr key={r.id} className={cn(r.kind === 'category' && 'font-medium')}>
                  <th className="text-left font-normal" style={{ paddingLeft: `${r.depth}rem` }}>
                    {r.name}
                  </th>
                  {r.months.map((v, i) => (
                    <td key={MONTHS[i]} className="px-1">
                      {money(v)}
                    </td>
                  ))}
                  <td className="px-1">{money(r.total)}</td>
                </tr>
              )),
              <tr key={type} className="border-t font-semibold">
                <th className="text-left">{acctCtgRootName[type]}</th>
                {t.months.map((v, i) => (
                  <td key={MONTHS[i]} className="px-1">
                    {money(v)}
                  </td>
                ))}
                <td className="px-1">{money(t.total)}</td>
              </tr>,
            ]
          })}
        </tbody>
      </table>
    </details>
  )
}
