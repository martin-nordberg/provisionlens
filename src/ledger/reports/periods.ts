import { getEndDate, getStartDate, type Period, periodRegex } from '@/ledger/core/Period.ts'

// Report periods and comparisons [FR-RPT-2, D: OQ-RPT-7]. A period is written as a short string, so it can live in
// the page's address and in saved views:
//   "2026", "2026-Q3", "2026-11"   a calendar year, quarter or month
//   "ytd"                          this year to date
//   "t12"                          the trailing 12 months, ending today
//   "2026-01-05~2026-03-31"        a custom range
// The default is the calendar year, with the trailing 12 months one click away. Dates are ISO calendar dates; the
// current year ends today, as the statements always have (nothing after today is reported).

export type PeriodKind = 'year' | 'quarter' | 'month' | 'ytd' | 't12' | 'custom'

export interface ResolvedPeriod {
  spec: string
  kind: PeriodKind
  start: string
  end: string
  label: string
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const customRegex = /^(\d{4}-\d{2}-\d{2})~(\d{4}-\d{2}-\d{2})$/

/** An ISO date as a UTC date (calendar arithmetic only, no time zones). */
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`)
const fromDate = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(iso: string, days: number): string {
  const d = toDate(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return fromDate(d)
}

/** Adds months, keeping the day but clamping it to the month's end (Mar 31 − 1 month = Feb 28). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const index = y * 12 + (m - 1) + n
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** "Jan 5, 2026". */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return `${months[m - 1]} ${d}, ${y}`
}

/** "Jan 2026" for a "YYYY-MM" month. */
export function monthLabel(month: string): string {
  return `${months[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
}

export function isPeriodSpec(spec: string): boolean {
  if (spec === 'ytd' || spec === 't12' || periodRegex.test(spec)) return true
  const m = customRegex.exec(spec)
  return !!m && m[1]! <= m[2]! && fromDate(toDate(m[1]!)) === m[1] && fromDate(toDate(m[2]!)) === m[2]
}

export function periodKindOf(spec: string): PeriodKind {
  if (spec === 'ytd' || spec === 't12') return spec
  if (spec.includes('~')) return 'custom'
  if (spec.includes('-Q')) return 'quarter'
  return spec.length === 7 ? 'month' : 'year'
}

/** The calendar period's label: "2026", "Q3 2026", "Nov 2026". */
function calendarLabel(spec: string): string {
  if (spec.includes('-Q')) return `Q${spec.slice(6)} ${spec.slice(0, 4)}`
  if (spec.length === 7) return monthLabel(spec)
  return spec
}

/** The period's dates and label. `today` is an ISO date. */
export function resolvePeriod(spec: string, today: string): ResolvedPeriod {
  const kind = periodKindOf(spec)
  if (kind === 'ytd')
    return { spec, kind, start: `${today.slice(0, 4)}-01-01`, end: today, label: `${today.slice(0, 4)} to date` }
  if (kind === 't12')
    return { spec, kind, start: addDays(addMonths(today, -12), 1), end: today, label: 'Last 12 months' }
  if (kind === 'custom') {
    const [start, end] = spec.split('~') as [string, string]
    return { spec, kind, start, end, label: rangeLabel(start, end) }
  }
  const start = getStartDate(spec as Period)
  let end: string = getEndDate(spec as Period)
  // getEndDate ends the current year today; keep that, and also stop the year at today when asked about a later year.
  if (kind === 'year' && spec === today.slice(0, 4)) end = today
  return { spec, kind, start, end, label: calendarLabel(spec) }
}

export function rangeLabel(start: string, end: string): string {
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${shortDate(start).replace(/, \d{4}$/, '')} – ${shortDate(end)}`
    : `${shortDate(start)} – ${shortDate(end)}`
}

/** The calendar period `steps` before or after (years, quarters or months). */
export function shiftCalendarPeriod(spec: string, steps: number): string {
  const year = Number(spec.slice(0, 4))
  const kind = periodKindOf(spec)
  if (kind === 'year') return String(year + steps)
  const per = kind === 'quarter' ? 4 : 12
  const index = Number(kind === 'quarter' ? spec.slice(6) : spec.slice(5)) - 1 + steps
  const y = year + Math.floor(index / per)
  const i = (((index % per) + per) % per) + 1
  return kind === 'quarter' ? `${y}-Q${i}` : `${y}-${String(i).padStart(2, '0')}`
}

/** What a report compares its period with [FR-RPT-2]. The budget comparison comes with the budget (P7). */
export type Comparison = 'none' | 'previous' | 'last-year'

export const comparisons: readonly { value: Comparison; label: string }[] = [
  { value: 'none', label: 'No comparison' },
  { value: 'previous', label: 'Previous period' },
  { value: 'last-year', label: 'Same period last year' },
]

/** The period to compare with, or null for none. */
export function comparisonPeriod(p: ResolvedPeriod, comparison: Comparison, today: string): ResolvedPeriod | null {
  if (comparison === 'none') return null
  const calendar = p.kind === 'year' || p.kind === 'quarter' || p.kind === 'month'
  if (calendar) {
    const steps = comparison === 'previous' ? -1 : p.kind === 'year' ? -1 : p.kind === 'quarter' ? -4 : -12
    const shifted = resolvePeriod(shiftCalendarPeriod(p.spec, steps), today)
    // This year runs to today, so its comparison does too (the same days last year), not the whole year.
    if (p.kind === 'year' && p.end !== `${p.spec}-12-31`) {
      const end = addMonths(p.end, -12)
      return { ...shifted, end, label: `${shifted.label} to ${shortDate(end).replace(/, \d{4}$/, '')}` }
    }
    return shifted
  }
  if (comparison === 'last-year' || p.kind === 'ytd') {
    const start = addMonths(p.start, -12)
    const end = addMonths(p.end, -12)
    const label =
      p.kind === 'ytd' ? `${start.slice(0, 4)} to ${shortDate(end).replace(/, \d{4}$/, '')}` : rangeLabel(start, end)
    return { spec: `${start}~${end}`, kind: 'custom', start, end, label }
  }
  // The same number of days just before.
  const days = Math.round((toDate(p.end).getTime() - toDate(p.start).getTime()) / 86_400_000)
  const end = addDays(p.start, -1)
  const start = addDays(end, -days)
  return { spec: `${start}~${end}`, kind: 'custom', start, end, label: rangeLabel(start, end) }
}
