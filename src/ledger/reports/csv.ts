import type { Cell, ColumnSpec } from '@/ledger/reports/columns.ts'
import { deriveCells } from '@/ledger/reports/columns.ts'
import type { ReportSection } from '@/ledger/reports/grouping.ts'

// CSV export of a report's table [FR-RPT-6] (RFC 4180, CRLF line ends). Amounts are plain decimals ("-1234.56"),
// so spreadsheets read them as numbers; nesting is shown by indenting the row label.

/**
 * One CSV field: quoted when it holds a quote, comma or line break, and kept from running as a spreadsheet formula
 * [code review 2026-12-15, S7]. Vendor names and descriptions come from bank files, so text starting with =, +, -,
 * @, a tab or a carriage return gets a leading apostrophe (OWASP's CSV injection advice); plain numbers ("-1234.56",
 * "-12.5%") are left alone so spreadsheets read them as numbers.
 */
export function csvField(field: string): string {
  const safe = /^[=+\-@\t\r]/.test(field) && !/^[-+]?\d+(\.\d+)?%?$/.test(field) ? `'${field}` : field
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return `${rows.map((r) => r.map(csvField).join(',')).join('\r\n')}\r\n`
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
