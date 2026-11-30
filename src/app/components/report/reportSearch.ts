import type { Crumb } from '@/app/shell/Breadcrumbs.tsx'
import type { Grouping } from '@/ledger/reports/grouping.ts'
import { type Comparison, isPeriodSpec } from '@/ledger/reports/periods.ts'

// Reports' filters live in the page's address [FR-UI-23], so back and forward, reload, a second window and saved
// views [FR-RPT-7] all reopen the same report. Each route validates its search params with these.

/** The filters in the address: only those that differ from the defaults, so addresses stay short. */
export interface ReportSearch {
  period: string
  compare?: Comparison
  group?: Grouping
  /** Leave out rows that are zero in every column [FR-RPT-5]. */
  hideZero?: boolean
}

/** The filters with their defaults filled in. */
export type ReportFilters = Required<ReportSearch>

export function withDefaults(search: ReportSearch, group: Grouping = 'tree'): ReportFilters {
  return {
    period: search.period,
    compare: search.compare ?? 'none',
    group: search.group ?? group,
    hideZero: search.hideZero ?? false,
  }
}

/** A period from the address; a bare year arrives as a number (search params are JSON). */
export function periodParam(raw: unknown, fallback: string): string {
  const s = typeof raw === 'number' ? String(raw) : raw
  return typeof s === 'string' && isPeriodSpec(s) ? s : fallback
}

const comparisonValues: readonly Comparison[] = ['none', 'previous', 'last-year']
const groupingValues: readonly Grouping[] = ['tree', 'role', 'planning', 'vendor']

export function reportSearch(
  search: Record<string, unknown>,
  defaults: { period: string; group?: Grouping },
): ReportSearch {
  const out: ReportSearch = { period: periodParam(search.period, defaults.period) }
  if (search.compare !== 'none' && comparisonValues.includes(search.compare as Comparison)) {
    out.compare = search.compare as Comparison
  }
  if (search.group !== (defaults.group ?? 'tree') && groupingValues.includes(search.group as Grouping)) {
    out.group = search.group as Grouping
  }
  if (search.hideZero === true) out.hideZero = true
  return out
}

/** The drill-down trail a page passes on, if it was drilled into [FR-UI-22]. */
export function trailParam(search: Record<string, unknown>): { trail?: Crumb[] } {
  return Array.isArray(search.trail) ? { trail: search.trail as Crumb[] } : {}
}

/** The default period: this calendar year [D: OQ-RPT-7]. */
export function thisYear(): string {
  return String(new Date().getFullYear())
}

/** What a printed report shows, e.g. "Income Statement 2026, by role, compared with the same period last year". */
export function printTitle(title: string, f: ReportFilters): string {
  const by = { tree: '', role: ', by role', planning: ', by planning group', vendor: ', by vendor' }[f.group]
  const vs = { none: '', previous: ', compared with the previous period', 'last-year': ', compared with last year' }[
    f.compare
  ]
  return `${title}${by}${vs}`
}
