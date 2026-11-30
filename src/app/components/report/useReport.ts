import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useAccounts, useCategories, useVendors } from '@/app/ledger/ledgerData.ts'
import type { Crumb } from '@/app/shell/Breadcrumbs.tsx'
import type { Ledger } from '@/ledger/reports/grouping.ts'
import type { DateRange, RangeTotal, RangeTotalsOptions } from '@/ledger/services/reports/IReportQrySvc.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'

// Hooks shared by the report pages.

const NONE: never[] = []

/** The accounts, categories and vendors that reports group by. */
export function useLedger(): Ledger {
  const accounts = useAccounts()
  const categories = useCategories()
  const vendors = useVendors()
  return useMemo(() => ({ accounts, categories, vendors }), [accounts, categories, vendors])
}

/** Totals per account for each range, refreshed on every change. Undefined until the first answer. */
export function useRangeTotals(ranges: DateRange[], options: RangeTotalsOptions = {}): RangeTotal[] | undefined {
  const plain = ranges.map(({ start, end }) => ({ start, end }))
  return useStoreQuery(getStoreClient(), 'reports', 'rangeTotals', plain, options).data
}

export function useRangeTotalsOrEmpty(ranges: DateRange[], options: RangeTotalsOptions = {}): RangeTotal[] {
  return useRangeTotals(ranges, options) ?? NONE
}

/** Updates some of the page's search params (its filters), keeping the rest. */
export function useSetSearch<S extends object>(): (patch: Partial<S>) => void {
  const navigate = useNavigate()
  const location = useRouterState({ select: (s) => s.location })
  return (patch) =>
    void navigate({
      to: location.pathname as '/',
      search: { ...(location.search as S), ...patch } as never,
      replace: false,
    })
}

/** The trail a drill-down from this page carries: Past, then this report as it's shown now [FR-UI-22]. */
export function useReportTrail(label: string): Crumb[] {
  const href = useRouterState({ select: (s) => s.location.href })
  return useMemo(
    () => [
      { label: 'Past', href: '/past' },
      { label, href },
    ],
    [label, href],
  )
}
