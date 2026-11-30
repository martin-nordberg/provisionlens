import { useMemo } from 'react'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { type ExpandedBudget, expandBudget } from '@/engine/budget/expand.ts'
import { loanStates } from '@/engine/budget/loanPayment.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { type Rollup, rollup } from '@/ledger/budget/rollup.ts'
import type { IsoDate } from '@/ledger/core/IsoDate.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'

// Budget data for pages [FR-BUD-1]: budgets and lines from the store worker, refreshed on every change, and the
// budget engine's expansion of a year's lines with the ledger's roles and loan balances.

const NONE: never[] = []

export function useBudgets(): Budget[] {
  return useStoreQuery(getStoreClient(), 'budgets', 'findBudgetsAll').data ?? NONE
}

export function useBudgetLines(bdgtId: string | undefined): BudgetLine[] {
  const all = useStoreQuery(getStoreClient(), 'budgetLines', 'findBudgetLinesAll').data ?? NONE
  return useMemo(() => all.filter((l) => l.bdgtId === bdgtId), [all, bdgtId])
}

/** Ledger balances in each account's normal direction (cents) at the end of `asOf`. */
export function useBalances(asOf: string): Map<string, number> {
  const accounts = useAccounts()
  const rows = useStoreQuery(getStoreClient(), 'transactions', 'findAccountBalancesAsOf', asOf as IsoDate).data
  return useMemo(() => {
    const type = new Map(accounts.map((a) => [a.id as string, a.acctType]))
    const out = new Map<string, number>()
    for (const r of rows ?? []) {
      const t = type.get(r.acctId)
      const debitNormal = t === 'ASSET' || t === 'EXPENSE'
      out.set(r.acctId, debitNormal ? r.debit - r.credit : r.credit - r.debit)
    }
    return out
  }, [rows, accounts])
}

export interface BudgetView {
  expanded: ExpandedBudget
  rollup: Rollup
}

/** A budget's lines expanded for its year and rolled up by the category tree. Loans start from today's balances. */
export function useBudgetView(budget: Budget | undefined, lines: readonly BudgetLine[]): BudgetView {
  const accounts = useAccounts()
  const categories = useCategories()
  const today = todayIso()
  const balances = useBalances(today)
  return useMemo(() => {
    const roles = new Map(accounts.map((a) => [a.id as string, a.role as string]))
    const loans = loanStates(accounts, balances, today)
    const expanded = expandBudget(
      lines.map((l) => ({ ...l, id: l.id as string })),
      budget?.year ?? Number(today.slice(0, 4)),
      { profiles: budget?.profiles, roles, loans },
    )
    return { expanded, rollup: rollup(expanded.byTarget, accounts, categories) }
  }, [budget, lines, accounts, categories, balances, today])
}
