import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { type PeriodKind, periodKindOf, resolvePeriod, shiftCalendarPeriod } from '@/ledger/reports/periods.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { cn } from '@/lib/utils'
import { TipLabel } from '../TipLabel.tsx'

// A report's period [FR-RPT-2, D: OQ-RPT-7]: a calendar year, quarter or month (with previous and next), this year
// to date, the trailing 12 months, or a custom range. Periods are short strings (src/ledger/reports/periods.ts).

const kinds: { kind: PeriodKind; label: string }[] = [
  { kind: 'year', label: 'Year' },
  { kind: 'quarter', label: 'Quarter' },
  { kind: 'month', label: 'Month' },
  { kind: 'ytd', label: 'Year to date' },
  { kind: 't12', label: 'Last 12 months' },
  { kind: 'custom', label: 'Custom' },
]

/** A custom range from two dates, earlier first (ISO dates sort as text). */
const orderedRange = (a: string, b: string) => [a, b].sort().join('~')

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

/** The period of another kind that covers the same time (the end of a range picks its year, quarter or month). */
export function convertPeriodSpec(spec: string, kind: PeriodKind, today = todayIso()): string {
  const p = resolvePeriod(spec, today)
  const end = p.end
  const year = Number(end.slice(0, 4))
  const month = Number(end.slice(5, 7))
  if (kind === 'year') return String(year)
  if (kind === 'quarter') return `${year}-Q${Math.ceil(month / 3)}`
  if (kind === 'month') return `${year}-${pad(month)}`
  if (kind === 'custom') return `${p.start}~${p.end}`
  return kind
}

export function ReportPeriodPicker({
  period,
  onChange,
  label = 'Period',
  tip,
  kinds: allowed,
}: {
  period: string
  onChange: (period: string) => void
  label?: string
  tip: string
  /** The kinds offered (a balance sheet, at a date, has no use for ranges). */
  kinds?: PeriodKind[]
}) {
  const today = todayIso()
  const kind = periodKindOf(period)
  const offered = kinds.filter((k) => !allowed || allowed.includes(k.kind))
  const year = Number(period.slice(0, 4))
  const index = kind === 'quarter' ? Number(period.slice(6)) : kind === 'month' ? Number(period.slice(5)) : 1
  const thisYear = Number(today.slice(0, 4))
  const years = Array.from({ length: 30 }, (_, i) => thisYear + 1 - i)
  const set = (y: number, i: number) =>
    onChange(kind === 'year' ? String(y) : kind === 'quarter' ? `${y}-Q${i}` : `${y}-${pad(i)}`)
  const [start, end] = kind === 'custom' ? (period.split('~') as [string, string]) : ['', '']
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TipLabel htmlFor="report-period" tip={tip}>
        {label}
      </TipLabel>
      <nav id="report-period" aria-label="Period length" className="flex flex-wrap rounded-md border p-0.5">
        {offered.map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={k.kind === kind}
            onClick={() => k.kind !== kind && onChange(convertPeriodSpec(period, k.kind, today))}
            className={cn(
              'rounded px-2 py-0.5 text-sm',
              k.kind === kind ? 'bg-accent font-medium' : 'text-muted-foreground',
            )}
          >
            {k.label}
          </button>
        ))}
      </nav>
      {(kind === 'year' || kind === 'quarter' || kind === 'month') && (
        <>
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label="Previous period"
            onClick={() => onChange(shiftCalendarPeriod(period, -1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <select
            aria-label="Year"
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={year}
            onChange={(e) => set(Number(e.target.value), index)}
          >
            {(years.includes(year) ? years : [year, ...years]).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          {kind !== 'year' && (
            <select
              aria-label={kind === 'quarter' ? 'Quarter' : 'Month'}
              className="h-8 rounded-md border bg-background px-2 text-sm"
              value={index}
              onChange={(e) => set(year, Number(e.target.value))}
            >
              {Array.from({ length: kind === 'quarter' ? 4 : 12 }, (_, i) => i + 1).map((i) => (
                <option key={i} value={i}>
                  {kind === 'quarter' ? `Q${i}` : monthNames[i - 1]}
                </option>
              ))}
            </select>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label="Next period"
            onClick={() => onChange(shiftCalendarPeriod(period, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </>
      )}
      {kind === 'custom' && (
        <>
          <Input
            type="date"
            aria-label="From"
            className="h-8 w-36"
            value={start}
            max={end}
            onChange={(e) => e.target.value && onChange(orderedRange(e.target.value, end))}
          />
          <span aria-hidden>–</span>
          <Input
            type="date"
            aria-label="To"
            className="h-8 w-36"
            value={end}
            min={start}
            onChange={(e) => e.target.value && onChange(orderedRange(start, e.target.value))}
          />
        </>
      )}
    </div>
  )
}
