import { useMemo } from 'react'
import { expandBudget } from '@/engine/budget/expand.ts'
import { loanStates } from '@/engine/budget/loanPayment.ts'
import { type BudgetPlan, type BudgetYear, budgetPlanItems } from '@/engine/budget/toPlan.ts'
import type { LedgerSnapshot } from '@/engine/model/fromLedger.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { ancestorsOf } from '@/ledger/budget/lines.ts'
import type { HouseholdFile, ScenarioT } from '@/schema/model.ts'
import { getStoreClient, useStoreQuery } from './storeClient.ts'

// The budget joined into the plan [FR-BUD-23]: for scenarios whose expenses come from the budget, the budgets for the
// base date's year (year 1) and the next (year 2) become their expense items. Loans start from the ledger snapshot's
// balances, the day before the base date.

export type BudgetLink = (s: ScenarioT) => BudgetPlan | null

export function useBudgetLink(file: HouseholdFile | null, snapshot: LedgerSnapshot | null): BudgetLink | null {
  const client = getStoreClient()
  const wanted = !!file?.scenarios.some((s) => s.expensesFrom === 'budget')
  const budgets = useStoreQuery(client, 'budgets', 'findBudgetsAll').data
  const lines = useStoreQuery(client, 'budgetLines', 'findBudgetLinesAll').data
  const categories = useStoreQuery(client, 'accountCategories', 'findAccountCategoriesAll').data
  const accounts = useStoreQuery(client, 'accounts', 'findAccountsAll').data
  return useMemo((): BudgetLink | null => {
    if (!wanted || !file || !snapshot || !budgets || !lines || !categories || !accounts) return null
    const tree = { accounts, categories }
    const type = new Map<string, AcctTypeStr>([
      ...accounts.map((a) => [a.id as string, a.acctType] as const),
      ...categories.map((c) => [c.id as string, c.acctType] as const),
    ])
    const role = new Map<string, string>(accounts.map((a) => [a.id as string, a.role as string]))
    // A category's role is the one all its accounts share.
    for (const c of categories) {
      const under = accounts.filter((a) => ancestorsOf({ acctId: a.id }, tree).includes(c.id))
      const roles = new Set(under.map((a) => a.role))
      if (roles.size === 1) role.set(c.id, [...roles][0] as string)
    }
    const loans = loanStates(accounts, snapshot.balances, snapshot.asOf)
    const year1 = Number(file.household.baseDate.slice(0, 4))
    const yearOf = (y: number): BudgetYear | null => {
      const b = budgets.find((x) => x.year === y)
      if (!b) return null
      const ls = lines.filter((l) => l.bdgtId === b.id).map((l) => ({ ...l, id: l.id as string }))
      const expanded = expandBudget(ls, y, { profiles: b.profiles, roles: role, loans })
      return { year: y, lines: ls, occurrences: expanded.occurrences }
    }
    const one = yearOf(year1)
    if (!one) return () => null
    const two = yearOf(year1 + 1)
    const typeOf = (t: string) => type.get(t)
    const roleOf = (t: string) => role.get(t)
    return (s) =>
      budgetPlanItems(one, two, { typeOf, roleOf, inflation: s.assumptions.inflation.mean }, s.home !== undefined)
  }, [wanted, file, snapshot, budgets, lines, categories, accounts])
}
