import { type ColumnSpec, comparisonColumns, type LabeledRange, rangeColumns } from '@/ledger/reports/columns.ts'
import { asOfRanges, type ColumnsMode, monthRanges, trailingMonths, yearRanges } from '@/ledger/reports/multiPeriod.ts'
import { type Comparison, comparisonPeriod, resolvePeriod, shortDate } from '@/ledger/reports/periods.ts'

// The ranges and columns of the statements [RPT-LED-1, RPT-LED-2], Year over Year [RPT-LED-8] and Monthly Averages
// [RPT-LED-9]. `today` is an ISO date.

export interface Layout {
  ranges: LabeledRange[]
  columns: ColumnSpec[]
  /** The report's period, for its title: "2026", "2026 by month", "2022–2026". */
  label: string
}

/** The statement's ranges and columns: its period (and comparison), or multi-period columns. */
export function statementLayout(
  f: { period: string; compare: Comparison },
  mode: ColumnsMode,
  asOf: boolean,
  today: string,
): Layout {
  const p = resolvePeriod(f.period, today)
  const year = Number(p.end.slice(0, 4))
  if (mode === 'months') {
    const months = monthRanges(year, today)
    const ranges = asOf ? asOfRanges(months, (r) => shortDate(r.end).replace(/, \d{4}$/, '')) : months
    const columns = rangeColumns(ranges.map((r) => r.label))
    if (!asOf) columns.push({ label: 'Total', source: { sum: ranges.map((_, i) => i) } })
    return { ranges, columns, label: `${year} by month` }
  }
  if (mode !== 'one') {
    const n = Number(mode.slice(6))
    const years = yearRanges(year, n, today)
    const ranges = asOf ? asOfRanges(years, (r) => shortDate(r.end)) : years
    return { ranges, columns: rangeColumns(ranges.map((r) => r.label)), label: `${year - n + 1}–${year}` }
  }
  const c = comparisonPeriod(p, f.compare, today)
  const range = (r: { start: string; end: string; label: string }): LabeledRange =>
    asOf ? { start: '', end: r.end, label: shortDate(r.end) } : { start: r.start, end: r.end, label: r.label }
  const ranges = [range(p), ...(c ? [range(c)] : [])]
  const columns = c
    ? comparisonColumns(ranges[0]!.label, ranges[1]!.label)
    : [{ label: ranges[0]!.label, source: { range: 0 } }]
  return { ranges, columns, label: p.label }
}

/** The latest year and the `years` before it; this year to date is compared with earlier years to the same date. */
export function yearOverYearLayout(year: number, years: number, today: string) {
  const ranges: LabeledRange[] = yearRanges(year, years + 1, today, true)
  const last = ranges.length - 1
  const columns: ColumnSpec[] = [
    ...rangeColumns(ranges.map((r) => r.label)),
    { label: 'Change', source: { change: [last - 1, last] } },
    { label: 'Change %', source: { percentChange: [last - 1, last] } },
  ]
  return { ranges, columns }
}

/** The complete months before this one, with each row's average and median month. */
export function monthlyAveragesLayout(months: number, today: string) {
  const ranges = trailingMonths(months, today)
  const all = ranges.map((_, i) => i)
  const columns: ColumnSpec[] = [
    { label: 'Average month', source: { average: all } },
    { label: 'Median month', source: { median: all } },
    { label: 'Total', source: { sum: all } },
  ]
  return { ranges, columns }
}
