import { useMemo } from 'react'
import { type BudgetLink, makeBudgetLink } from '@/engine/budget/link.ts'
import type { LedgerSnapshot } from '@/engine/model/fromLedger.ts'
import type { HouseholdFile } from '@/schema/model.ts'
import { getStoreClient, useStoreQuery } from './storeClient.ts'

// The budget joined into the plan [FR-BUD-23]: for scenarios whose expenses come from the budget, the budgets for the
// base date's year (year 1) and the next (year 2) become their expense items. Loans start from the ledger snapshot's
// balances, the day before the base date.

export type { BudgetLink }

export function useBudgetLink(file: HouseholdFile | null, snapshot: LedgerSnapshot | null): BudgetLink | null {
  const client = getStoreClient()
  const wanted = !!file?.scenarios.some((s) => s.expensesFrom === 'budget')
  const budgets = useStoreQuery(client, 'budgets', 'findBudgetsAll').data
  const lines = useStoreQuery(client, 'budgetLines', 'findBudgetLinesAll').data
  const categories = useStoreQuery(client, 'accountCategories', 'findAccountCategoriesAll').data
  const accounts = useStoreQuery(client, 'accounts', 'findAccountsAll').data
  return useMemo((): BudgetLink | null => {
    if (!wanted || !file || !snapshot || !budgets || !lines || !categories || !accounts) return null
    return makeBudgetLink({ file, snapshot, budgets, lines, categories, accounts })
  }, [wanted, file, snapshot, budgets, lines, categories, accounts])
}
