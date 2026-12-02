import { ACTIVE_TOGGLE, TOGGLE_GROUP } from '@/app/components/toggleStyle.ts'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { householdOutputs } from '@/engine/building/outputs.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import { fanSummary } from '@/engine/recommend/fan.ts'
import type { YearRow } from '@/engine/sim/path.ts'
import { cn } from '@/lib/utils'
import { type Phase, useConsole } from '@/state/consoleStore.ts'
import { money } from './KpiTiles.tsx'
import { hasWorkingYears } from './phase.ts'

// The working years' outputs in the shared Console [FR-BLD-5, FR-BLD-6]: the savings rate, the debt-free date and net
// worth at the hand-off to retirement (the median across paths once the full run is in; the deterministic path while a
// lever moves), beside the phase selector [FR-UI-21, D: OQ-UI-4].

export function PhaseSelector({ prep }: { prep: Prepared }) {
  const phase = useConsole((s) => s.phase)
  const set = useConsole((s) => s.set)
  if (!hasWorkingYears(prep)) return null
  return (
    <ToggleGroup
      type="single"
      size="sm"
      className={TOGGLE_GROUP}
      value={phase}
      onValueChange={(v) => v && set({ phase: v as Phase })}
      aria-label="Phase"
    >
      <ToggleGroupItem value="working" className={ACTIVE_TOGGLE}>
        Working years
      </ToggleGroupItem>
      <ToggleGroupItem value="retirement" className={ACTIVE_TOGGLE}>
        Retirement
      </ToggleGroupItem>
      <ToggleGroupItem value="all" className={ACTIVE_TOGGLE}>
        Whole life
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 1000) / 10}%`)

export function BuildingOutputs({ prep, rows, dim }: { prep: Prepared; rows: readonly YearRow[]; dim: boolean }) {
  const detail = useConsole((s) => s.detail)
  const draft = useConsole((s) => s.draft)
  const baseline = useConsole((s) => s.baseline)
  const o = householdOutputs(rows)
  // Median real net worth at the end of the last working year, across paths (when the full run matches).
  const median = (d: typeof detail) => {
    if (!d?.netWorth || o.lastWorkingYear === null) return null
    const point = fanSummary(d.netWorth, d.paths, d.years, prep.baseYear).find((p) => p.year === o.lastWorkingYear)
    return point?.p50 ?? null
  }
  const worth = draft === null ? (median(detail) ?? o.netWorthAtRetirement) : o.netWorthAtRetirement
  const baseWorth = median(baseline?.detail ?? null)
  const tiles = [
    { id: 'savings-rate', label: 'Savings rate (first year)', text: pct(o.savingsRate) },
    { id: 'avg-savings-rate', label: 'Savings rate (working years)', text: pct(o.averageSavingsRate) },
    {
      id: 'debt-free',
      label: 'Debt-free',
      text: !o.hadDebt ? 'No debt' : o.debtFreeYear === null ? 'Not within the plan' : String(o.debtFreeYear),
    },
    {
      id: 'net-worth',
      label: o.lastWorkingYear === null ? 'Net worth at retirement' : `Net worth at the end of ${o.lastWorkingYear}`,
      text: worth === null ? '—' : money(worth),
      delta: worth !== null && baseWorth !== null && Math.abs(worth - baseWorth) > 1 ? worth - baseWorth : null,
    },
  ]
  return (
    <section
      aria-label="Working years"
      // Dimmed and busy while the next result is computed.
      aria-busy={dim}
      className={cn('grid gap-2 rounded-lg border p-3 transition-opacity', dim && 'opacity-60')}
    >
      <h2 className="font-semibold text-sm">Working years</h2>
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2" data-testid="building-tiles">
        {tiles.map((t) => (
          <div key={t.id} className="rounded-md border p-2" data-testid={`tile-${t.id}`}>
            <dt className="text-[11px] text-muted-foreground">{t.label}</dt>
            <dd className="font-mono font-semibold text-sm tabular-nums">{t.text}</dd>
            {'delta' in t && t.delta !== null && t.delta !== undefined && (
              <dd
                className={
                  t.delta > 0
                    ? 'text-[11px] text-emerald-700 dark:text-emerald-400'
                    : 'text-[11px] text-red-700 dark:text-red-400'
                }
              >
                {t.delta > 0 ? '+' : '−'}
                {money(Math.abs(t.delta))} vs baseline
              </dd>
            )}
          </div>
        ))}
      </dl>
      {o.shortfallYears.length > 0 && (
        <p className="text-destructive text-xs" role="status">
          Savings are drawn to cover a shortfall in {o.shortfallYears.length} working year
          {o.shortfallYears.length > 1 ? 's' : ''}, starting {o.shortfallYears[0]}.
        </p>
      )}
    </section>
  )
}
