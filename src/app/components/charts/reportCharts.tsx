import type { ReactNode } from 'react'
import { compactMoney } from './ChartFrame.tsx'

// Shared pieces of the ledger's report charts [FR-RPT-1, FR-RPT-4, FR-UI-29]: one palette, where the same account
// or category keeps its color in every chart, a legend that names every series (identity never by color alone), and
// money axes in compact dollars.

export const AXIS = { fontSize: 11, fill: 'var(--muted-foreground)' }

const palette = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
  'var(--series-7)',
]

/** A stable color for an account, category or other key: the same key always gets the same color. */
export function seriesColor(key: string): string {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return palette[h % palette.length]!
}

/** Fixed colors for the statement-level series. */
export const roleColors = {
  income: 'var(--series-3)',
  spending: 'var(--series-2)',
  assets: 'var(--series-1)',
  liabilities: 'var(--series-5)',
  net: 'var(--foreground)',
}

/** Cents on an axis: "$12k". */
export const centsTick = (cents: number) => compactMoney(cents / 100)

export function ChartLegend({ items }: { items: { label: string; color: string; dashed?: boolean; bar?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs" aria-label="Legend">
      {items.map((l) => (
        <li key={l.label} className="flex items-center gap-1">
          <svg width="16" height="10" aria-hidden>
            {l.bar ? (
              <rect x="0" y="1" width="16" height="8" rx="2" fill={l.color} />
            ) : (
              <line
                x1="0"
                y1="5"
                x2="16"
                y2="5"
                stroke={l.color}
                strokeWidth="2"
                strokeDasharray={l.dashed ? '3 2' : undefined}
              />
            )}
          </svg>
          {l.label}
        </li>
      ))}
    </ul>
  )
}

/** A report chart's frame: its legend above the plot. The table below the chart is its table equivalent. */
export function ReportChart({
  title,
  legend,
  children,
}: {
  title: string
  legend?: { label: string; color: string; dashed?: boolean; bar?: boolean }[]
  children: ReactNode
}) {
  return (
    <figure aria-label={title} className="flex h-full flex-col gap-1">
      {legend && <ChartLegend items={legend} />}
      <div className="min-h-0 flex-1">{children}</div>
    </figure>
  )
}
