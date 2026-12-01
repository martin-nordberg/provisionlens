import type { ReactNode } from 'react'
import { useBudgetLines, useBudgets } from '@/app/budget/budgetData.ts'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { runCommand, useEditable } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { activationPatch } from '@/ledger/budget/lines.ts'
import { NoPlensFile } from '../home/NoPlensFile.tsx'
import { StartBudget } from '../nextYear/StartBudget.tsx'
import { PageHeader } from '../PageHeader.tsx'

// This Year's pages [FR-UI-19, FR-BUD-1]: this year's budget against what has happened. They show recorded facts, the
// same in every scenario (FR-UI-25). A year without a budget can start one; a draft can be made active, which keeps
// its lines as the original version [FR-BUD-15].

export const thisBudgetYear = () => new Date().getFullYear()

export function ThisYearFrame({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description: string
  actions?: ReactNode
  children: (budget: Budget, lines: readonly BudgetLine[]) => ReactNode
}) {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="flex h-full flex-col overflow-auto p-4">
      <PageHeader title={title} description={description} actions={file ? actions : undefined} />
      {file ? <WithBudget>{children}</WithBudget> : <NoPlensFile />}
    </div>
  )
}

function WithBudget({ children }: { children: (budget: Budget, lines: readonly BudgetLine[]) => ReactNode }) {
  const year = thisBudgetYear()
  const budgets = useBudgets()
  const budget = budgets.find((b) => b.year === year)
  const lines = useBudgetLines(budget?.id)
  if (!budget) return <StartBudget key={year} year={year} />
  return (
    <div className="flex flex-col gap-3">
      {budget.status === 'draft' && <Activate budget={budget} lines={lines} others={budgets} />}
      {children(budget, lines)}
    </div>
  )
}

function Activate({ budget, lines, others }: { budget: Budget; lines: readonly BudgetLine[]; others: Budget[] }) {
  const editable = useEditable()
  const activate = async () => {
    // Last year's budget, if still active, is closed first: only one budget is active [D: OQ-BUD-18].
    for (const b of others) {
      if (b.status === 'active' && b.id !== budget.id) {
        if (!(await runCommand('budgets', 'patchBudget', { id: b.id, status: 'closed' }))) return
      }
    }
    await runCommand('budgets', 'patchBudget', activationPatch(budget, lines) as never)
  }
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
      <span>
        The {budget.year} budget is still a draft. Make it active to track the year: its lines are kept as the original
        version, and later changes are compared with it.
      </span>
      <Button size="sm" disabled={!editable} onClick={() => void activate()}>
        Make it active
      </Button>
    </div>
  )
}
