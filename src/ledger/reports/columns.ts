import type { DateRange } from '@/ledger/services/reports/IReportQrySvc.ts'

// A report's columns [FR-RPT-2]: amounts for date ranges, and columns derived from them (the change between two,
// the change as a percentage, an average or a median). Reports query their ranges once and derive the rest.

export type ColumnSource =
  | { range: number }
  | { change: [from: number, to: number] }
  | { percentChange: [from: number, to: number] }
  | { average: number[] }
  | { median: number[] }
  | { sum: number[] }

export interface ColumnSpec {
  label: string
  source: ColumnSource
}

/** A cell: cents, or a fraction for percentages; null where there's nothing to show (a change from zero). */
export type Cell = { kind: 'money'; value: number; range?: number } | { kind: 'percent'; value: number | null }

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

/** The row's cells for the given columns, from its amount per range. Averages and medians round to the cent. */
export function deriveCells(values: readonly number[], specs: readonly ColumnSpec[]): Cell[] {
  return specs.map(({ source }): Cell => {
    if ('range' in source) return { kind: 'money', value: values[source.range] ?? 0, range: source.range }
    if ('change' in source)
      return { kind: 'money', value: (values[source.change[1]] ?? 0) - (values[source.change[0]] ?? 0) }
    if ('percentChange' in source) {
      const from = values[source.percentChange[0]] ?? 0
      const to = values[source.percentChange[1]] ?? 0
      return { kind: 'percent', value: from === 0 ? null : (to - from) / Math.abs(from) }
    }
    if ('sum' in source) return { kind: 'money', value: source.sum.reduce((s, i) => s + (values[i] ?? 0), 0) }
    const picked = ('average' in source ? source.average : source.median).map((i) => values[i] ?? 0)
    if ('average' in source) {
      return { kind: 'money', value: picked.length ? Math.round(picked.reduce((s, v) => s + v, 0) / picked.length) : 0 }
    }
    return { kind: 'money', value: median(picked) }
  })
}

/** Plain amount columns, one per range. */
export function rangeColumns(labels: readonly string[]): ColumnSpec[] {
  return labels.map((label, range) => ({ label, source: { range } }))
}

/** The ranges and their labels, for a report that has them. */
export interface LabeledRange extends DateRange {
  label: string
}

/** A period against a comparison: both amounts, the change, and the change as a percentage [FR-RPT-2]. */
export function comparisonColumns(current: string, comparison: string): ColumnSpec[] {
  return [
    { label: current, source: { range: 0 } },
    { label: comparison, source: { range: 1 } },
    { label: 'Change', source: { change: [1, 0] } },
    { label: 'Change %', source: { percentChange: [1, 0] } },
  ]
}
