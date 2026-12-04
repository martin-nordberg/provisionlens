import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { TableHeading } from '../table/TableHeading.tsx'
import { HEAD, HEAD_ROW, ROW, TABLE, type TableStyle, TOTAL_ROW, tdClass } from '../table/tableStyles.ts'

// A plain report table [FR-RPT-6, NFR-UI-3, FR-UI-28]: a heading row and rows of cells, numbers right-aligned, in the
// report style (or the compact report style inside a card or panel). Charts' table equivalents use it.

export interface DataRow {
  key: string
  cells: ReactNode[]
  /** Bold, with a rule above (a total). */
  total?: boolean
  testId?: string
  className?: string
}

export function DataTable({
  caption,
  columns,
  rows,
  textColumns = 1,
  className,
  compact,
  tips,
}: {
  caption: string
  columns: string[]
  rows: DataRow[]
  /** How many leading columns are text (left-aligned). */
  textColumns?: number
  className?: string
  /** The compact report style (12 px), for a table inside a card, panel or dialog. */
  compact?: boolean
  /** Tooltips for headings that aren't self-evident, by heading. */
  tips?: Record<string, string>
}) {
  const style: TableStyle = compact ? 'compact' : 'report'
  return (
    <table className={cn(TABLE[style], className)}>
      <caption className="sr-only">{caption}</caption>
      <thead className={HEAD[style]}>
        <tr className={HEAD_ROW}>
          {columns.map((c, i) => (
            <TableHeading key={c} style={style} label={c} tip={tips?.[c]} num={i >= textColumns} />
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} data-testid={r.testId} className={cn(ROW[style], r.total && TOTAL_ROW, r.className)}>
            {r.cells.map((c, i) =>
              i === 0 ? (
                <th
                  key={columns[i]}
                  scope="row"
                  className={cn(tdClass(style), r.total ? 'font-semibold' : 'font-normal')}
                >
                  {c}
                </th>
              ) : (
                <td key={columns[i]} className={tdClass(style, i >= textColumns)}>
                  {c}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
