import { useMemo } from 'react'
import { targetOf, targetOptions } from '@/app/budget/budgetRows.ts'
import { useBudgetTracking } from '@/app/budget/budgetTracking.ts'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { earmarkBalances, rolloverMonths, rollsOver } from '@/engine/budget/sinking.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { formatCents } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import { ThisYearFrame } from './ThisYearFrame.tsx'

// This Year › Sinking funds [FR-BUD-20, RPT-BUD-8]: irregular lines tracked against their year's total rather than
// month by month, earmarked money set aside and spent [D: OQ-BUD-9], and lines whose unspent amounts roll over
// [D: OQ-BUD-10], through this month.

export function SinkingFundsPage() {
  return (
    <ThisYearFrame
      title="Sinking funds"
      description="Money set aside for irregular expenses, and budgets that roll over."
    >
      {(budget, lines) => <SinkingFunds budget={budget} lines={lines} />}
    </ThisYearFrame>
  )
}

function SinkingFunds({ budget, lines }: { budget: Budget; lines: readonly BudgetLine[] }) {
  const accounts = useAccounts()
  const categories = useCategories()
  const t = useBudgetTracking(budget, lines)
  const through = Number(t.today.slice(5, 7))
  const labels = useMemo(
    () => new Map(targetOptions(accounts, categories).map((o) => [o.value, o.label])),
    [accounts, categories],
  )
  const label = (l: (typeof t.lines)[number]) =>
    [labels.get(targetOf(l)) ?? 'A deleted account', l.description].filter(Boolean).join(' · ')
  const sum = (m: readonly number[] | undefined, n = 12) => (m ?? []).slice(0, n).reduce((s, v) => s + v, 0)

  const irregular = t.lines.filter((l) => l.pattern.kind === 'irregular')
  const rolling = t.lines.filter((l) => rollsOver(l))
  return (
    <div className="grid max-w-4xl gap-6">
      <section aria-label="Irregular lines and earmarks" className="grid gap-1">
        <h3 className="font-medium text-sm">Irregular expenses</h3>
        {irregular.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            No irregular lines. In the budget editor, choose “Irregular” for spending that comes unevenly, like car
            repairs.
          </p>
        ) : (
          <DataTable
            caption={`Irregular lines ${t.year}`}
            columns={['Line', 'Year’s total', 'Spent so far', 'Left for the year', 'Set aside', 'Earmark balance']}
            rows={irregular.map((l) => {
              const share = t.expanded.byLine.get(l.id) ?? []
              const actual = t.actuals.byLine.get(l.id) ?? []
              const annual = sum(share)
              const spent = sum(actual, through)
              const e = l.earmark ? earmarkBalances(share, actual, through) : undefined
              const balance = e?.at(-1)?.balance ?? 0
              return {
                key: l.id,
                testId: 'sinking-row',
                cells: [
                  label(l),
                  formatCents(annual),
                  formatCents(spent),
                  <span key="l" className={cn(annual - spent < 0 && 'text-unfavorable')}>
                    {formatCents(annual - spent)}
                  </span>,
                  e ? formatCents(sum(e.map((x) => x.setAside))) : '',
                  e ? (
                    <span key="b" className={cn(balance < 0 && 'text-unfavorable')}>
                      {formatCents(balance)}
                    </span>
                  ) : (
                    'Not earmarked'
                  ),
                ],
              }
            })}
          />
        )}
      </section>
      <section aria-label="Rolled-over lines" className="grid gap-1">
        <h3 className="font-medium text-sm">Rolling over</h3>
        {rolling.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            No line rolls over unspent amounts. Turn it on for a line in the budget editor’s inspector.
          </p>
        ) : (
          <DataTable
            caption={`Lines that roll over, this month ${t.year}`}
            columns={['Line', 'This month’s budget', 'Carried in', 'Available', 'Spent this month']}
            rows={rolling.map((l) => {
              const r = rolloverMonths(t.expanded.byLine.get(l.id) ?? [], t.actuals.byLine.get(l.id) ?? [], through).at(
                -1,
              )!
              return {
                key: l.id,
                testId: 'rollover-row',
                cells: [
                  label(l),
                  formatCents(r.budget),
                  formatCents(r.carried),
                  formatCents(r.available),
                  formatCents(r.actual),
                ],
              }
            })}
          />
        )}
      </section>
    </div>
  )
}
