import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { Crumb } from '@/app/shell/Breadcrumbs.tsx'
import type { Drill } from '@/ledger/reports/grouping.ts'

// Drill-down [FR-RPT-3, FR-UI-24]: a report amount opens the transactions behind it in a filtered register, with the
// trail back to the report [FR-UI-22].

export interface TransactionsSearch {
  start?: string
  end?: string
  /** Account ids, comma-separated. */
  accts?: string
  /** A vendor id, or "none". */
  vendor?: string
  text?: string
  /** Cents. */
  min?: number
  max?: number
  review?: boolean
  cleared?: 'cleared' | 'uncleared'
  /** What was drilled into, for the page's title ("Groceries, 2026"). */
  label?: string
  trail?: Crumb[]
}

export function drillSearch(drill: Drill, range: { start: string; end: string }, label: string, trail: Crumb[]) {
  const search: TransactionsSearch = {
    ...(range.start ? { start: range.start } : {}),
    end: range.end,
    accts: drill.acctIds.join(','),
    ...(drill.vndrId ? { vendor: drill.vndrId } : {}),
    label,
    trail,
  }
  return search
}

export function DrillLink({
  drill,
  range,
  label,
  trail,
  children,
}: {
  drill: Drill
  range: { start: string; end: string }
  /** Names the amount for the transactions page's title and the trail. */
  label: string
  trail: Crumb[]
  children: ReactNode
}) {
  return (
    <Link
      to="/past/transactions"
      search={drillSearch(drill, range, label, trail)}
      className="hover:underline"
      title={`Show the transactions behind this amount (${label})`}
    >
      {children}
    </Link>
  )
}
