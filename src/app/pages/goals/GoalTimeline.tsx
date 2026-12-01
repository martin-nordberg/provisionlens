import { Link } from '@tanstack/react-router'
import { Term } from '@/app/components/help/Term.tsx'
import { type GoalStatus, STATUS_LABEL, type TimelineItem } from '@/engine/goals/report.ts'
import { cn } from '@/lib/utils'

// The goal timeline [RPT-BLD-1, FR-GOAL-36, D8]: every goal on one timeline across both phases, each bar from its
// first need to its last, colored by status, with the hand-off to retirement marked. Each bar opens the goal's page.

export const STATUS_CLASS: Record<GoalStatus | 'pending', string> = {
  'on-track': 'bg-emerald-600 dark:bg-emerald-500',
  'at-risk': 'bg-amber-500 dark:bg-amber-400',
  'off-track': 'bg-red-600 dark:bg-red-500',
  pending: 'bg-muted-foreground/40',
}

export function GoalTimeline({
  items,
  from,
  to,
  handOff,
  status,
}: {
  items: TimelineItem[]
  from: number
  to: number
  /** The year retirement starts, marked on the axis (null without working years). */
  handOff: number | null
  status: (goalIndex: number) => GoalStatus | null
}) {
  const span = Math.max(1, to - from + 1)
  const x = (year: number) => `${((year - from) / span) * 100}%`
  const ticks: number[] = []
  for (let y = Math.ceil(from / 5) * 5; y <= to; y += 5) ticks.push(y)
  return (
    <section aria-label="Goal timeline" className="grid gap-1 rounded-lg border p-3">
      <h2 className="font-semibold text-sm">Timeline</h2>
      <div className="grid grid-cols-[minmax(8rem,14rem)_1fr] gap-x-3 gap-y-1 text-xs">
        <span />
        <div className="relative h-4 text-[10px] text-muted-foreground">
          {ticks.map((t) => (
            <span key={t} className="-translate-x-1/2 absolute" style={{ left: x(t) }}>
              {t}
            </span>
          ))}
        </div>
        {items.map((it) => {
          const st = status(it.goal.index)
          const left = x(Math.max(from, it.start))
          const width = `${(Math.max(1, Math.min(to, it.end) - Math.max(from, it.start) + 1) / span) * 100}%`
          const label = `${it.goal.name}: ${it.start === it.end ? it.start : `${it.start}–${it.end}`}, ${
            st ? STATUS_LABEL[st] : 'not yet simulated'
          }`
          return (
            <div key={it.goal.id} className="contents" data-testid="timeline-row">
              <Link
                to="/goals/$goalId"
                params={{ goalId: it.goal.id }}
                className="truncate text-brand hover:underline"
                title={it.goal.name}
              >
                {it.goal.name}
              </Link>
              <div className="relative h-5 rounded-sm bg-muted/40">
                {handOff !== null && handOff >= from && handOff <= to && (
                  <span aria-hidden className="absolute inset-y-0 w-px bg-foreground/40" style={{ left: x(handOff) }} />
                )}
                <Link
                  to="/goals/$goalId"
                  params={{ goalId: it.goal.id }}
                  aria-label={label}
                  title={label}
                  className={cn(
                    'absolute inset-y-0.5 min-w-2 rounded-sm',
                    STATUS_CLASS[st ?? 'pending'],
                    !it.goal.must && 'opacity-70',
                  )}
                  style={{ left, width }}
                />
              </div>
            </div>
          )
        })}
      </div>
      <p className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        {(['on-track', 'at-risk', 'off-track'] as const).map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span aria-hidden className={cn('inline-block size-2.5 rounded-sm', STATUS_CLASS[s])} />
            {STATUS_LABEL[s]}
          </span>
        ))}
        <span>
          Faded: <Term id="nice-to-have">nice-to-have</Term>.
        </span>
        {handOff !== null && <span>The line marks retirement ({handOff}).</span>}
      </p>
    </section>
  )
}
