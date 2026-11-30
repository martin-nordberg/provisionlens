import { useNavigate } from '@tanstack/react-router'
import { useBudgets } from '@/app/budget/budgetData.ts'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { runCommand, useEditable } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import { genBdgtId } from '@/ledger/budget/BdgtId.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import { cn } from '@/lib/utils'
import { NoPlensFile } from '../home/NoPlensFile.tsx'
import { PageHeader } from '../PageHeader.tsx'
import { BudgetEditor } from './editor/BudgetEditor.tsx'

// Next Year › Budget editor [FR-BUD-1, FR-BUD-13, FR-UI-19]: next year's budget and the year after's, both drafts with
// full patterns and calendar [D: OQ-BUD-19]. Next Year has one budget per year, not one per scenario (FR-UI-25).

export type NextYearSearch = { year?: number }

export const nextYears = (now = new Date()) => [now.getFullYear() + 1, now.getFullYear() + 2]

export function NextYearPage({ search }: { search: NextYearSearch }) {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="flex h-full flex-col p-4">
      <PageHeader
        title="Budget editor"
        description="Next year’s budget and the year after’s, line by line and month by month."
      />
      {file ? <NextYearBudgets year={search.year ?? nextYears()[0]!} /> : <NoPlensFile />}
    </div>
  )
}

function NextYearBudgets({ year }: { year: number }) {
  const budgets = useBudgets()
  const navigate = useNavigate()
  const budget = budgets.find((b) => b.year === year)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div role="tablist" aria-label="Budget year" className="flex items-center gap-1">
        {nextYears().map((y, i) => (
          <button
            key={y}
            type="button"
            role="tab"
            aria-selected={y === year}
            className={cn(
              'rounded-md px-3 py-1 text-sm',
              y === year ? 'bg-muted font-medium' : 'text-muted-foreground',
            )}
            onClick={() => void navigate({ to: '/next-year', search: { year: y } })}
          >
            {y} {i === 0 ? '(next year)' : '(the year after)'}
          </button>
        ))}
        {budget && <BudgetStatus budget={budget} />}
      </div>
      {budget ? <BudgetEditor key={budget.id} budget={budget} /> : <StartBudget year={year} />}
    </div>
  )
}

function BudgetStatus({ budget }: { budget: Budget }) {
  const label = { draft: 'Draft', active: 'Active', closed: 'Closed' }[budget.status]
  return <span className="ml-auto rounded border px-2 py-0.5 text-muted-foreground text-xs">{label}</span>
}

/** A year without a budget: start one (P7.5 adds the other starting points). */
function StartBudget({ year }: { year: number }) {
  const editable = useEditable()
  return (
    <div className="flex max-w-xl flex-col items-start gap-2 rounded-md border p-4 text-sm">
      <p>There’s no budget for {year} yet.</p>
      <Button
        disabled={!editable}
        onClick={() => void runCommand('budgets', 'createBudget', { id: genBdgtId(), year })}
      >
        Start a blank budget
      </Button>
    </div>
  )
}
