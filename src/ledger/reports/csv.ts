import type { Cell, ColumnSpec } from '@/ledger/reports/columns.ts'
import { deriveCells } from '@/ledger/reports/columns.ts'
import type { ReportSection } from '@/ledger/reports/grouping.ts'

// CSV export of a report's table [FR-RPT-6] (RFC 4180, CRLF line ends). Amounts are plain decimals ("-1234.56"),
// so spreadsheets read them as numbers; nesting is shown by indenting the row label.

const quote = (field: string) => (/[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field)

export function toCsv(rows: readonly (readonly string[])[]): string {
  return `${rows.map((r) => r.map(quote).join(',')).join('\r\n')}\r\n`
}

/** Cents as a plain decimal: -123456 → "-1234.56". */
export function csvCents(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

export function csvCell(cell: Cell): string {
  if (cell.kind === 'money') return csvCents(cell.value)
  return cell.value === null ? '' : `${(cell.value * 100).toFixed(1)}%`
}

/** A total line below the sections, e.g. "Net income". */
export interface TotalLine {
  label: string
  values: number[]
}

/** The report table as CSV rows: a header, each section's rows and total, then the total lines. */
export function reportCsvRows(
  sections: readonly ReportSection[],
  columns: readonly ColumnSpec[],
  totals: readonly TotalLine[] = [],
  options: { hideZero?: boolean } = {},
): string[][] {
  const out: string[][] = [['', ...columns.map((c) => c.label)]]
  const line = (label: string, values: readonly number[]) => [label, ...deriveCells(values, columns).map(csvCell)]
  for (const s of sections) {
    out.push([s.heading])
    for (const r of s.rows) {
      if (options.hideZero && r.values.every((v) => v === 0)) continue
      out.push(line(`${'  '.repeat(r.depth + 1)}${r.label}`, r.values))
    }
    out.push(line(`Total ${s.heading.toLowerCase()}`, s.totals))
  }
  for (const t of totals) out.push(line(t.label, t.values))
  return out
}
