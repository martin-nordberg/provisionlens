import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { TableHeading } from './TableHeading.tsx'
import { HEAD_ROW, ROW, TABLE, TOTAL_ROW, tdClass } from './tableStyles.ts'

// A compact report table [FR-UI-28, D: OQ-UI-17]: a small read-only table inside a card, side panel or dialog, at
// 12 px, in the report style (no frame of its own, light grey headings, hairline rows).

export interface CompactColumn {
  header: string
  tip?: string
  /** A column of numbers: right-aligned, tabular figures. */
  num?: boolean
}

export interface CompactRow {
  key: string
  cells: ReactNode[]
  /** A total: a heavier line above, semibold. */
  total?: boolean
  /** Picked out (the chosen strategy, say): semibold, without the total's line. */
  emphasis?: boolean
  className?: string
}

export function CompactTable({
  label,
  columns,
  rows,
  className,
  testId,
}: {
  /** The table's name, for assistive technology. */
  label: string
  columns: CompactColumn[]
  rows: CompactRow[]
  className?: string
  testId?: string
}) {
  return (
    <table aria-label={label} className={cn(TABLE.compact, className)} data-testid={testId}>
      <thead>
        <tr className={HEAD_ROW}>
          {columns.map((c) => (
            <TableHeading key={c.header} style="compact" label={c.header} tip={c.tip} num={c.num} />
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={cn(ROW.compact, r.total && TOTAL_ROW, r.emphasis && 'font-semibold', r.className)}>
            {r.cells.map((cell, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row's cells are positional, one per column
              <td key={i} className={tdClass('compact', columns[i]?.num)}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
