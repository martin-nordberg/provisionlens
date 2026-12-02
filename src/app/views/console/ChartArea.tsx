import { ArrowDown, ArrowUp, LayoutGrid } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ClaimCurveChart, FanChart, IncomeChart, TaxChart } from '@/app/components/charts/ConsoleCharts.tsx'
import { ACTIVE_TOGGLE } from '@/app/components/toggleStyle.ts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { toggleVariants } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { YM } from '@/engine/core/dates.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import { leadClaim } from '@/engine/recommend/claims.ts'
import { accountMedians, fanSummary } from '@/engine/recommend/fan.ts'
import type { CandidateMetrics } from '@/engine/recommend/metrics.ts'
import type { Recommendation } from '@/engine/recommend/recommend.ts'
import { cn } from '@/lib/utils'
import { useConsole } from '@/state/consoleStore.ts'
import { CHART_LABELS, type ChartId, TILE_LABELS, useLayout } from '@/state/layoutStore.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { DollarsToggle } from '../results/ResultsView.tsx'
import { pathLabel } from './DetailStrip.tsx'
import { crop, inRange, phaseRange } from './phase.ts'

/** Main chart area with tabs [FR-OUT-2, FR-OUT-3, FR-UI-17]. */
export function ChartArea({ prep, claim, dim }: { prep: Prepared; claim: YM | null; dim: boolean }) {
  const charts = useLayout((s) => s.charts).filter((c) => c.visible)
  const [tab, setTab] = useState<ChartId>('claimCurve')
  const current = charts.find((c) => c.id === tab)?.id ?? charts[0]?.id ?? null
  const result = useConsole((s) => s.result)
  const detail = useConsole((s) => s.detail)
  const detailClaim = useConsole((s) => s.detailClaim)
  const baseline = useConsole((s) => s.baseline)
  const set = useConsole((s) => s.set)
  const real = useSettings((s) => s.dollars) === 'real'
  const [stacked, setStacked] = useState(false)
  const detailOk = detail && detailClaim === claim
  const curve = useMemo(() => claimCurve(prep, result), [prep, result])
  const pathPct = useConsole((s) => s.pathPct)
  const sel = detailOk ? detail.pctPaths[pathPct] : null

  const phase = useConsole((s) => s.phase)
  const range = useMemo(() => phaseRange(prep, phase), [prep, phase])
  const keep = useMemo(() => inRange(range), [range])
  const selRows = useMemo(() => (sel ? crop(sel.rows, range) : []), [sel, range])
  const fan = useMemo(
    () =>
      detailOk ? fanSummary(detail.liquid, detail.paths, detail.years, prep.baseYear).filter((p) => keep(p.year)) : [],
    [detailOk, detail, prep.baseYear, keep],
  )
  const worth = useMemo(
    () =>
      detailOk
        ? fanSummary(detail.netWorth, detail.paths, detail.years, prep.baseYear).filter((p) => keep(p.year))
        : [],
    [detailOk, detail, prep.baseYear, keep],
  )
  const baseWorth = useMemo(
    () =>
      baseline?.detail?.netWorth
        ? fanSummary(baseline.detail.netWorth, baseline.detail.paths, baseline.detail.years, prep.baseYear).filter(
            (p) => keep(p.year),
          )
        : null,
    [baseline, prep.baseYear, keep],
  )
  const accounts = useMemo(
    () =>
      detailOk && stacked
        ? accountMedians(detail.byAccount, detail.paths, detail.years, prep.accounts.length, prep.baseYear, fan.length)
        : null,
    [detailOk, stacked, detail, prep, fan.length],
  )
  const baseFan = useMemo(
    () =>
      baseline?.detail
        ? fanSummary(baseline.detail.liquid, baseline.detail.paths, baseline.detail.years, prep.baseYear).filter((p) =>
            keep(p.year),
          )
        : null,
    [baseline, prep.baseYear, keep],
  )

  return (
    <section
      aria-label="Charts"
      aria-busy={dim}
      className={cn('grid min-h-0 content-start gap-2 rounded-lg border p-3 transition-opacity', dim && 'opacity-60')}
    >
      <div className="flex flex-wrap items-center gap-1">
        <div role="tablist" aria-label="Chart" className="flex gap-1">
          {charts.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={c.id === current}
              data-state={c.id === current ? 'on' : 'off'}
              onClick={() => setTab(c.id)}
              className={cn(toggleVariants({ variant: 'outline', size: 'sm' }), ACTIVE_TOGGLE)}
            >
              {CHART_LABELS[c.id]}
            </button>
          ))}
        </div>
        {current === 'fan' && (
          <Separator orientation="vertical" className="mx-1 data-vertical:h-5 data-vertical:self-center" />
        )}
        {current === 'fan' && (
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={stacked ? 'accounts' : 'total'}
            onValueChange={(v) => v && setStacked(v === 'accounts')}
            aria-label="Balance fan view"
          >
            <ToggleGroupItem value="total" className={ACTIVE_TOGGLE}>
              Total
            </ToggleGroupItem>
            <ToggleGroupItem value="accounts" className={ACTIVE_TOGGLE}>
              By account
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        <div className="ml-auto flex items-center gap-1">
          {(current === 'income' || current === 'taxes') && <DollarsToggle />}
          <LayoutMenu />
        </div>
      </div>
      {current === 'claimCurve' && result && (
        <ClaimCurveChart
          metrics={curve.metrics}
          age={prep.people[prep.claimant ?? 0].age}
          recommended={curve.recommended}
          shown={claim === null ? null : leadClaim(prep, claim)}
          successFloor={prep.scenario.objective.successFloor}
          baseline={prep.claimants.length === 2 ? null : (baseline?.result.metrics ?? null)}
          onPick={(c) => set({ inspect: curve.keyOf(c) })}
        />
      )}
      {current === 'fan' &&
        (detailOk ? (
          <FanChart
            fan={fan}
            baseline={baseFan}
            stacked={accounts}
            accountLabels={prep.accounts.map((a) => a.label)}
            path={sel && { label: pathLabel(sel.pct), rows: selRows }}
          />
        ) : (
          <Pending />
        ))}
      {current === 'netWorth' &&
        (detailOk ? <FanChart fan={worth} baseline={baseWorth} stacked={null} accountLabels={[]} /> : <Pending />)}
      {current === 'income' &&
        (sel ? <IncomeChart rows={selRows} real={real} pathName={pathLabel(sel.pct)} /> : <Pending />)}
      {current === 'taxes' &&
        (sel ? <TaxChart rows={selRows} real={real} pathName={pathLabel(sel.pct)} /> : <Pending />)}
    </section>
  )
}

function Pending() {
  return <p className="py-16 text-center text-muted-foreground text-xs">Simulating paths for this claiming date…</p>
}

function LayoutMenu() {
  const l = useLayout()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label="Console layout">
          <LayoutGrid />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>Charts</DropdownMenuLabel>
        {l.charts.map((c, i) => (
          <LayoutRow
            key={c.id}
            label={CHART_LABELS[c.id]}
            visible={c.visible}
            first={i === 0}
            last={i === l.charts.length - 1}
            onToggle={() => l.toggle('charts', c.id)}
            onMove={(d) => l.move('charts', c.id, d)}
          />
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Tiles</DropdownMenuLabel>
        {l.tiles.map((t, i) => (
          <LayoutRow
            key={t.id}
            label={TILE_LABELS[t.id]}
            visible={t.visible}
            first={i === 0}
            last={i === l.tiles.length - 1}
            onToggle={() => l.toggle('tiles', t.id)}
            onMove={(d) => l.move('tiles', t.id, d)}
          />
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => l.reset()}>Reset layout</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function LayoutRow({
  label,
  visible,
  first,
  last,
  onToggle,
  onMove,
}: {
  label: string
  visible: boolean
  first: boolean
  last: boolean
  onToggle: () => void
  onMove: (delta: number) => void
}) {
  return (
    <div className="flex items-center">
      <DropdownMenuCheckboxItem
        className="flex-1"
        checked={visible}
        onSelect={(e) => e.preventDefault()}
        onCheckedChange={onToggle}
      >
        {label}
      </DropdownMenuCheckboxItem>
      <button
        type="button"
        aria-label={`Move ${label} up`}
        disabled={first}
        className="p-1 text-muted-foreground disabled:opacity-30"
        onClick={() => onMove(-1)}
      >
        <ArrowUp className="size-3" />
      </button>
      <button
        type="button"
        aria-label={`Move ${label} down`}
        disabled={last}
        className="p-1 text-muted-foreground disabled:opacity-30"
        onClick={() => onMove(1)}
      >
        <ArrowDown className="size-3" />
      </button>
    </div>
  )
}

/**
 * The claim-age curve's points. With two people's claims searched, each of the first person's claiming months shows
 * the best pair that includes it, plotted at that month (FR-RET-2).
 */
function claimCurve(
  prep: Prepared,
  result: { metrics: CandidateMetrics[]; recommendation: Recommendation | null } | null,
) {
  const metrics = result?.metrics ?? []
  if (prep.claimants.length < 2) {
    return { metrics, recommended: result?.recommendation?.best.claim ?? null, keyOf: (c: number) => c }
  }
  const best = new Map<number, CandidateMetrics>()
  for (const m of metrics) {
    const lead = leadClaim(prep, m.claim)
    const cur = best.get(lead)
    if (!cur || m.terminal.p50 > cur.terminal.p50) best.set(lead, m)
  }
  const keys = new Map([...best].map(([lead, m]) => [lead, m.claim]))
  const rec = result?.recommendation?.best.claim
  return {
    metrics: [...best].map(([lead, m]) => ({ ...m, claim: lead })).sort((a, b) => a.claim - b.claim),
    recommended: rec === undefined ? null : leadClaim(prep, rec),
    keyOf: (c: number) => keys.get(c) ?? c,
  }
}
