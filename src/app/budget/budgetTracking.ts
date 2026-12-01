import { useMemo } from 'react'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { actualsByAccountVendor, type BudgetActuals, matchActuals, monthRanges } from '@/engine/budget/actuals.ts'
import { type ExpandedBudget, expandBudget, type Occurrence } from '@/engine/budget/expand.ts'
import { trackedOccurrences } from '@/engine/budget/forecast.ts'
import { loanStates } from '@/engine/budget/loanPayment.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { lineTargetFor } from '@/ledger/budget/lines.ts'
import type { Months } from '@/ledger/budget/rollup.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { useBalances } from './budgetData.ts'

// A budget tracked against its year's actuals [FR-BUD-15 to FR-BUD-18]: the budget's occurrences (the current lines or
// the original version), with percentage lines following actual income; actuals by posted date, matched to lines.

export type BudgetVersion = 'current' | 'original'

/** A line as tracked: its id, target and pattern (the original version's lines keep their ids). */
type TrackLine = Pick<
  BudgetLine,
  'acctId' | 'acctCtgId' | 'vndrId' | 'pattern' | 'description' | 'rollover' | 'earmark'
> & {
  id: string
}

export interface BudgetTracking {
  year: number
  today: string
  lines: TrackLine[]
  expanded: ExpandedBudget
  /** The budget as tracked: percentage lines follow actual income through the current month. */
  occurrences: Occurrence[]
  actuals: BudgetActuals
  /** Actuals per account (all vendors), budget direction. */
  byAccount: Map<string, Months>
  loading: boolean
}

export function useBudgetTracking(
  budget: Budget | undefined,
  current: readonly BudgetLine[],
  version: BudgetVersion = 'current',
): BudgetTracking {
  const accounts = useAccounts()
  const categories = useCategories()
  const today = todayIso()
  const year = budget?.year ?? Number(today.slice(0, 4))
  const ranges = useMemo(() => monthRanges(year), [year])
  const totals = useStoreQuery(getStoreClient(), 'reports', 'rangeTotals', ranges, { byVendor: true })
  // Loans start from their balance at the end of the year before.
  const balances = useBalances(`${year - 1}-12-31`)
  return useMemo(() => {
    const lines: TrackLine[] =
      version === 'original' && budget?.original
        ? budget.original.map((l) => ({ ...l, id: l.id as string }))
        : current.map((l) => ({ ...l, id: l.id as string }))
    const roleOf = new Map(accounts.map((a) => [a.id as string, a.role as string]))
    const typeOf = new Map(accounts.map((a) => [a.id as string, a.acctType]))
    const expanded = expandBudget(lines, year, {
      profiles: budget?.profiles,
      roles: roleOf,
      loans: loanStates(accounts, balances, `${year - 1}-12-31`),
    })
    const rows = actualsByAccountVendor(totals.data ?? [], typeOf)
    const byAccount = new Map<string, Months>()
    for (const r of rows) {
      const m = byAccount.get(r.acctId) ?? Array.from({ length: 12 }, () => 0)
      r.months.forEach((v, i) => {
        m[i]! += v
      })
      byAccount.set(r.acctId, m)
    }
    const annual = (id: string) => (expanded.byLine.get(id) ?? []).reduce((s, v) => s + v, 0)
    const tree = { accounts, categories }
    const cover = (acctId: string) => {
      const t = lineTargetFor(acctId, lines as never, tree)
      return t ? ('acctId' in t ? t.acctId : t.acctCtgId) : null
    }
    const actuals = matchActuals(
      lines.map((l) => ({
        id: l.id,
        acctId: l.acctId as string | undefined,
        acctCtgId: l.acctCtgId as string | undefined,
        vndrId: l.vndrId as string | undefined,
        annual: annual(l.id),
      })),
      rows,
      cover,
      new Set(expanded.byTarget.keys()),
      typeOf,
    )
    const occurrences = trackedOccurrences(expanded.occurrences, lines, byAccount, roleOf, today)
    return { year, today, lines, expanded, occurrences, actuals, byAccount, loading: totals.loading }
  }, [budget, current, version, accounts, categories, totals.data, totals.loading, balances, year, today])
}
