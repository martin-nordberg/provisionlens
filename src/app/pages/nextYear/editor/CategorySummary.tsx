import { useState } from 'react'
import type { BudgetView } from '@/app/budget/budgetData.ts'
import { ExplainDialog, type ExplainState } from '@/app/components/ExplainDialog.tsx'
import { HEAD, HEAD_ROW, ROW, TABLE, TOTAL_ROW, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { explainBudgetTotal } from '@/engine/explain/plans.ts'
import { centsToDollars } from '@/engine/money/index.ts'
import { acctCtgRootName } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { ancestorsOf, budgetableTypes } from '@/ledger/budget/lines.ts'
import { flattenRows } from '@/ledger/budget/rollup.ts'
import { formatDollars } from '@/lib/format.ts'
import { cn } from '@/lib/utils'

// The budget rolled up by the category tree [FR-BUD-4]: category subtotals and type totals by month.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const money = (cents: number) => formatDollars(centsToDollars(cents), { compact: true })

export function CategorySummary({ view, lines }: { view: BudgetView; lines: readonly BudgetLine[] }) {
  const accounts = useAccounts()
  const categories = useCategories()
  const [explain, setExplain] = useState<ExplainState>(null)
  // Explain a total [FR-UI-36]: the lines and occurrences behind it.
  const open = (title: string, inTotal: (target: { acctId?: string; acctCtgId?: string }) => boolean) =>
    setExplain({
      explanation: explainBudgetTotal(title, view.expanded.occurrences, lines, (o) => inTotal(o)),
      price: 1,
      source: 'The budget’s lines',
    })
  const under = (id: string) => (t: { acctId?: string; acctCtgId?: string }) =>
    t.acctId === id || t.acctCtgId === id || ancestorsOf(t as never, { accounts, categories }).includes(id as never)
  const typeOf = (t: { acctId?: string; acctCtgId?: string }) =>
    t.acctId
      ? accounts.find((a) => a.id === t.acctId)?.acctType
      : categories.find((c) => c.id === t.acctCtgId)?.acctType
  return (
    <details className="text-xs">
      <ExplainDialog state={explain} real={false} onClose={() => setExplain(null)} />
      <summary className="cursor-pointer text-muted-foreground">By category</summary>
      <table aria-label="Budget by category" className={cn(TABLE.report, 'mt-2')}>
        <thead className={HEAD.report}>
          <tr className={HEAD_ROW}>
            <th className={thClass('report')}>Account</th>
            {MONTHS.map((m) => (
              <th key={m} className={thClass('report', true)}>
                {m}
              </th>
            ))}
            <th className={thClass('report', true)}>Year</th>
          </tr>
        </thead>
        <tbody>
          {budgetableTypes.flatMap((type) => {
            const t = view.rollup.types[type]
            if (t.rows.length === 0) return []
            return [
              ...flattenRows(t.rows).map((r) => (
                <tr key={r.id} className={cn(ROW.report, r.kind === 'category' && 'font-medium')}>
                  <th className={cn(tdClass('report'), 'font-normal')} style={{ paddingLeft: `${r.depth}rem` }}>
                    {r.name}
                  </th>
                  {r.months.map((v, i) => (
                    <td key={MONTHS[i]} className={tdClass('report', true)}>
                      {money(v)}
                    </td>
                  ))}
                  <td className={tdClass('report', true)}>
                    <button
                      type="button"
                      className="hover:underline"
                      title="Explain this total"
                      onClick={() => open(r.name, under(r.id))}
                    >
                      {money(r.total)}
                    </button>
                  </td>
                </tr>
              )),
              <tr key={type} className={TOTAL_ROW}>
                <th className={tdClass('report')}>{acctCtgRootName[type]}</th>
                {t.months.map((v, i) => (
                  <td key={MONTHS[i]} className={tdClass('report', true)}>
                    {money(v)}
                  </td>
                ))}
                <td className={tdClass('report', true)}>
                  <button
                    type="button"
                    className="hover:underline"
                    title="Explain this total"
                    onClick={() => open(acctCtgRootName[type], (o) => typeOf(o) === type)}
                  >
                    {money(t.total)}
                  </button>
                </td>
              </tr>,
            ]
          })}
        </tbody>
      </table>
    </details>
  )
}
