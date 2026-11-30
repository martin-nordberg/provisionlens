import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// A plain report table: a header row and rows of cells, numbers right-aligned. Charts' table equivalents use it
// [FR-RPT-6, NFR-UI-3].

export interface DataRow {
  key: string
  cells: ReactNode[]
  /** Bold, with a rule above (a total). */
  total?: boolean
  testId?: string
}

export function DataTable({
  caption,
  columns,
  rows,
  textColumns = 1,
  className,
}: {
  caption: string
  columns: string[]
  rows: DataRow[]
  /** How many leading columns are text (left-aligned). */
  textColumns?: number
  className?: string
}) {
  return (
    <table className={cn('w-full text-sm', className)}>
      <caption className="sr-only">{caption}</caption>
      <thead className="sticky top-0 bg-background text-muted-foreground text-xs">
        <tr className="border-b">
          {columns.map((c, i) => (
            <th
              key={c}
              scope="col"
              className={cn('py-1 font-normal', i < textColumns ? 'pr-4 text-left' : 'pl-4 text-right')}
            >
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr
            key={r.key}
            data-testid={r.testId}
            className={cn('border-b border-border/50', r.total && 'border-t-2 font-semibold')}
          >
            {r.cells.map((c, i) =>
              i === 0 ? (
                <th
                  key={columns[i]}
                  scope="row"
                  className={cn('py-0.5 pr-4 text-left', r.total ? 'font-semibold' : 'font-normal')}
                >
                  {c}
                </th>
              ) : (
                <td
                  key={columns[i]}
                  className={cn('py-0.5', i < textColumns ? 'pr-4 text-left' : 'pl-4 text-right tabular-nums')}
                >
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
