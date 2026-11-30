import type { LabeledRange } from '@/ledger/reports/columns.ts'
import { addDays, addMonths, monthLabel, shortDate } from '@/ledger/reports/periods.ts'

// Multi-period columns [RPT-LED-1, RPT-LED-2, RPT-LED-8, RPT-LED-9]: the months of a year, a run of years, or the
// complete months before today. Nothing after today is reported, so the current month or year ends today. A balance
// sheet takes each range's end as its date.

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

/** How many columns a statement shows: one for the period, one per month of its year, or one per year. */
export type ColumnsMode = 'one' | 'months' | 'years-3' | 'years-5' | 'years-10'

export const columnsModes: readonly { value: ColumnsMode; label: string }[] = [
  { value: 'one', label: 'The period' },
  { value: 'months', label: 'Each month of the year' },
  { value: 'years-3', label: 'Last 3 years' },
  { value: 'years-5', label: 'Last 5 years' },
  { value: 'years-10', label: 'Last 10 years' },
]

/** The months of `year`; this year's only up to this month, which ends today. */
export function monthRanges(year: number, today: string): LabeledRange[] {
  const current = year === Number(today.slice(0, 4))
  const out: LabeledRange[] = []
  for (let m = 1; m <= 12; m++) {
    const start = `${year}-${pad(m)}-01`
    if (current && start > today) break
    const end = `${year}-${pad(m)}-${pad(lastDay(year, m))}`
    out.push({ start, end: current && end > today ? today : end, label: months[m - 1]! })
  }
  return out
}

/**
 * `n` calendar years ending with `lastYear`, oldest first. When `lastYear` is the current year it ends today; with
 * `sameDays`, every year then stops at the same day, so a year to date is compared with years to the same date.
 */
export function yearRanges(lastYear: number, n: number, today: string, sameDays = false): LabeledRange[] {
  const current = lastYear === Number(today.slice(0, 4))
  const out: LabeledRange[] = []
  for (let y = lastYear - n + 1; y <= lastYear; y++) {
    let end = `${y}-12-31`
    let label = String(y)
    if (current && (y === lastYear || sameDays)) {
      end = addMonths(today, (y - lastYear) * 12)
      if (y !== lastYear || sameDays) label = `${y} to ${shortDate(end).replace(/, \d{4}$/, '')}`
    }
    out.push({ start: `${y}-01-01`, end, label })
  }
  return out
}

/** The `n` complete months before today's month, oldest first. */
export function trailingMonths(n: number, today: string): LabeledRange[] {
  const firstOfThisMonth = `${today.slice(0, 7)}-01`
  const out: LabeledRange[] = []
  for (let i = n; i >= 1; i--) {
    const start = addMonths(firstOfThisMonth, -i)
    out.push({ start, end: addDays(addMonths(start, 1), -1), label: monthLabel(start.slice(0, 7)) })
  }
  return out
}

/** The ranges' end dates as balance-sheet dates (balances from the beginning). */
export function asOfRanges(ranges: readonly LabeledRange[], label: (r: LabeledRange) => string): LabeledRange[] {
  return ranges.map((r) => ({ start: '', end: r.end, label: label(r) }))
}

/** The `n` months ending with this one (which ends today), oldest first. */
export function recentMonths(n: number, today: string): LabeledRange[] {
  const firstOfThisMonth = `${today.slice(0, 7)}-01`
  const out: LabeledRange[] = []
  for (let i = n - 1; i >= 0; i--) {
    const start = addMonths(firstOfThisMonth, -i)
    const end = i === 0 ? today : addDays(addMonths(start, 1), -1)
    out.push({ start, end, label: monthLabel(start.slice(0, 7)) })
  }
  return out
}
