import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import {
  balanceDate,
  type LedgerFacts,
  lastYearStart,
  ledgerFacts,
  yearToDateStart,
} from '@/engine/model/ledgerFacts.ts'
import type { IsoDate } from '@/ledger/core/IsoDate.ts'
import { useDocument } from './documentStore.ts'
import { getStoreClient, useStoreQuery } from './storeClient.ts'

// The ledger's facts for the plan [P15.2]: accounts with roles, balances the day before the base date, last year's
// totals, and the budgets for years 1 and 2, from the open file's store. The one place the app builds them (the
// shell runs `useLedgerFactsSync`), so every view sees the same facts at the same time; the pure builder
// (src/engine/model/ledgerFacts.ts) is shared with the store worker, scripts and tests.

const useFacts = create<{ facts: LedgerFacts | null }>(() => ({ facts: null }))

/** The facts for the plan's base date; null until they've arrived (or for another base date). */
export function useLedgerFacts(baseDate: string | null): LedgerFacts | null {
  const facts = useFacts((s) => s.facts)
  return facts && baseDate && facts.asOf === balanceDate(baseDate) ? facts : null
}

/** Keeps the shared facts current with the open plan's base date and the ledger (mounted once, in the shell). */
export function useLedgerFactsSync(): void {
  const baseDate = useDocument((s) => s.file?.household.baseDate ?? null)
  const facts = useBuiltFacts(baseDate)
  useEffect(() => useFacts.setState({ facts }), [facts])
}

function useBuiltFacts(baseDate: string | null): LedgerFacts | null {
  const base = baseDate ?? '2027-01'
  const asOf = balanceDate(base) as IsoDate
  const client = getStoreClient()
  const accounts = useStoreQuery(client, 'accounts', 'findAccountsAll').data
  const categories = useStoreQuery(client, 'accountCategories', 'findAccountCategoriesAll').data
  const balanceRows = useStoreQuery(client, 'transactions', 'findAccountBalancesAsOf', asOf).data
  const lastYearRows = useStoreQuery(
    client,
    'transactions',
    'findAccountBalancesForPeriod',
    lastYearStart(base) as IsoDate,
    asOf,
  ).data
  const yearToDateRows = useStoreQuery(
    client,
    'transactions',
    'findAccountBalancesForPeriod',
    yearToDateStart(base) as IsoDate,
    asOf,
  ).data
  const budgets = useStoreQuery(client, 'budgets', 'findBudgetsAll').data
  const lines = useStoreQuery(client, 'budgetLines', 'findBudgetLinesAll').data
  return useMemo(() => {
    if (!baseDate || !accounts || !categories || !balanceRows || !lastYearRows || !yearToDateRows || !budgets || !lines)
      return null
    return ledgerFacts({ baseDate, accounts, categories, balanceRows, lastYearRows, yearToDateRows, budgets, lines })
  }, [baseDate, accounts, categories, balanceRows, lastYearRows, yearToDateRows, budgets, lines])
}
