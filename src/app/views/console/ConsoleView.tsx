import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ExplainDialog, type ExplainState } from '@/app/components/ExplainDialog.tsx'
import { CurrentPageHeader } from '@/app/pages/PageHeader.tsx'
import { setupItemTo } from '@/app/pages/setup/setupItems.ts'
import { Button } from '@/components/ui/button'
import { explainValue } from '@/engine/explain/explain.ts'
import type { YearTrace } from '@/engine/explain/trace.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { describeClaim, fraKey, leadAge } from '@/engine/recommend/claims.ts'
import { explain, inheritanceNote } from '@/engine/recommend/recommend.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { pathRows } from '@/engine/sim/monteCarlo.ts'
import { cn } from '@/lib/utils'
import { pinBaseline, shownClaim, useConsole } from '@/state/consoleStore.ts'
import { useDocument, withOverrides } from '@/state/documentStore.ts'
import {
  useActiveScenario,
  useEffectiveFile,
  useEffectivePrepared,
  useFile,
  useHasBudget,
  usePlanAccountCount,
} from '@/state/scenario.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { completeness, isComplete } from '../setup/completeness.ts'
import { BuildingOutputs, PhaseSelector } from './BuildingOutputs.tsx'
import { ChartArea } from './ChartArea.tsx'
import { DetailStrip, pathLabel } from './DetailStrip.tsx'
import { KpiTiles, money } from './KpiTiles.tsx'
import { LeverRail } from './LeverRail.tsx'
import { PensionDecisions } from './PensionDecision.tsx'
import { hasWorkingYears } from './phase.ts'
import { useConsoleRunner } from './useConsoleRunner.ts'

/** Console view [§8.2, FR-OUT-1]: levers, recommendation, charts and the year-by-year strip. */
export function ConsoleView() {
  const file = useFile()
  const saved = useActiveScenario()
  const accounts = usePlanAccountCount()
  const budget = useHasBudget()
  // The plan runs once the ledger's facts are in [P15.2].
  const engineFile = useEffectiveFile()
  if (!file || !saved) return null
  if (!isComplete(completeness(file, saved, accounts, budget))) return <Incomplete />
  if (!engineFile) return null
  return <ConsoleBody />
}

function Incomplete() {
  const navigate = useNavigate()
  const file = useFile()!
  const saved = useActiveScenario()!
  const accounts = usePlanAccountCount()
  const budget = useHasBudget()
  // The first item still missing something, or Family.
  const first = completeness(file, saved, accounts, budget).find((c) => !c.done)?.section ?? 'family'
  return (
    <div className="p-4">
      <CurrentPageHeader />
      <div className="mx-auto mt-12 max-w-md text-center text-sm">
        <p className="mb-3">Some facts are still missing. The Console needs the items on the Setup checklist.</p>
        <Button onClick={() => void navigate({ to: setupItemTo(first) as '/setup/file' })}>Go to Setup</Button>
      </div>
    </div>
  )
}

function ConsoleBody() {
  useConsoleRunner()
  const saved = useActiveScenario()!
  const effFile = useEffectiveFile()!
  const prep = useEffectivePrepared()
  const id = useDocument((s) => s.activeScenarioId)
  const c = useConsole()
  const claim = shownClaim(c)
  const effective = effFile.scenarios.find((s) => s.id === id) ?? effFile.scenarios[0]!

  const real = useSettings((s) => s.dollars) === 'real'
  const [explainState, setExplain] = useState<ExplainState>(null)

  // Deterministic preview: updates on every lever tick (draft) [FR-UI-9, NFR-UI-2].
  const preview = useMemo(() => {
    if (!prep || claim === null) return null
    try {
      const p: Prepared =
        c.draft === null
          ? prep
          : prepare(
              {
                ...effFile,
                scenarios: effFile.scenarios.map((s) =>
                  s.id === effective.id ? withOverrides(s, { [c.draft!.path]: c.draft!.value }) : s,
                ),
              },
              effective.id,
            )
      return { prep: p, result: runDeterministic(p, claim) }
    } catch {
      return null
    }
  }, [prep, claim, c.draft, effFile, effective.id])
  // The selected percentile path once the detail run for this date is in; the deterministic preview until then.
  const sel = c.draft === null && c.detail && c.detailClaim === claim ? c.detail.pctPaths[c.pathPct] : null

  if (!prep) return <p className="p-4 text-muted-foreground">The household could not be prepared; check Setup.</p>
  if (prep.candidates.length === 0)
    return <p className="p-4 text-muted-foreground">No claiming dates remain (past 70).</p>

  const rec = c.result?.recommendation ?? null
  const shown = c.result?.metrics.find((m) => m.claim === claim) ?? null
  const lines =
    rec && c.result
      ? explain(
          rec,
          c.result.metrics,
          { describe: (k) => describeClaim(prep, k), fra: fraKey(prep), age: leadAge(prep) },
          money,
        )
      : []
  const inhNote =
    c.result?.withoutInheritance !== undefined
      ? inheritanceNote(rec, c.result.withoutInheritance, (k) => describeClaim(prep, k))
      : null
  if (inhNote) lines.push(inhNote)
  const dim = c.stale || c.draft !== null
  const working = hasWorkingYears(prep)
  const showRetirement = !working || c.phase !== 'working'
  const showWorking = working && c.phase !== 'retirement'
  const previewRows = sel ? sel.rows : (preview?.result.rows ?? [])

  return (
    <div className="flex h-full min-h-0">
      <LeverRail saved={saved} effective={effective} prep={prep} />
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-auto p-3 [&>*]:shrink-0">
        <RunStatus />
        <CurrentPageHeader />
        {working && (
          <div className="flex items-center gap-2">
            <PhaseSelector prep={prep} />
            {/* The baseline also covers the working years [FR-BLD-6]; with the recommendation hidden, pin it here. */}
            {!showRetirement && <BaselineControls scenarioName={saved.name} />}
          </div>
        )}
        {showWorking && <BuildingOutputs prep={prep} rows={preview?.result.rows ?? previewRows} dim={dim} />}
        <section
          aria-label="Recommendation"
          hidden={!showRetirement}
          // Dimmed and busy while the next result is computed.
          aria-busy={dim}
          className={cn('grid gap-2 rounded-lg border p-3 transition-opacity', dim && 'opacity-60')}
        >
          {rec ? (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className="font-semibold text-base" data-testid="recommendation">
                  Claim at {describeClaim(prep, rec.best.claim)}
                </h2>
                <span className="text-muted-foreground text-xs">
                  {c.result?.preview ? `preview, ${c.result.paths} paths` : `${c.result?.paths} paths`}
                  {!rec.floorsMet && ' — no date meets the success floor'}
                </span>
                <BaselineControls scenarioName={saved.name} />
              </div>
              <ul className="grid gap-0.5 text-xs" data-testid="explanation">
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
              <KpiTiles shown={shown} baselineClaim={claim} />
            </>
          ) : (
            <p className="text-muted-foreground text-xs">
              {c.status === 'error' ? `Run failed: ${c.error}` : 'Running the simulation…'}
            </p>
          )}
        </section>
        {showRetirement && c.result?.pensions && c.result.pensions.length > 0 && (
          <div className={cn('grid gap-2 transition-opacity', dim && 'opacity-60')}>
            <PensionDecisions prep={prep} pensions={c.result.pensions} />
          </div>
        )}
        <ChartArea prep={prep} claim={claim} dim={dim} />
        <DetailStrip
          rows={sel ? sel.rows : (preview?.result.rows ?? [])}
          label={sel ? pathLabel(sel.pct) : 'Deterministic path'}
          path={sel}
          names={[prep.people[0].name, prep.people[1].name]}
          onPct={(pathPct) => c.set({ pathPct })}
          onExplain={(year, col) => {
            if (claim === null) return
            // Re-run the path shown (a percentile Monte Carlo path or the deterministic one), capturing that year.
            const trace: YearTrace = { year }
            if (sel) pathRows(prep, prep.scenario.simulation.seed, sel.path, claim, trace)
            else if (preview) runDeterministic(preview.prep, claim, false, trace)
            const e = trace.data && explainValue(trace.data, col)
            if (!e) {
              toast.info('No breakdown for this column.')
              return
            }
            setExplain({
              explanation: e,
              price: trace.data!.price,
              source: `${sel ? pathLabel(sel.pct) : 'Deterministic path'}, claiming ${describeClaim(prep, claim)}`,
            })
          }}
        />
        <ExplainDialog state={explainState} real={real} onClose={() => setExplain(null)} />
      </div>
    </div>
  )
}

function RunStatus() {
  const status = useConsole((s) => s.status)
  const progress = useConsole((s) => s.progress)
  const cancel = useConsole((s) => s.cancel)
  const preview = useConsole((s) => s.result?.preview)
  if (status !== 'running') return <div className="h-1" aria-hidden />
  return (
    <div className="flex items-center gap-2 text-xs" role="status" aria-live="polite">
      <div className="h-1.5 flex-1 overflow-hidden rounded bg-muted">
        <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      <span className="w-40 text-muted-foreground">
        {preview === undefined ? 'Preview' : 'Full run'} {Math.round(progress * 100)}%
      </span>
      {cancel && (
        <Button size="xs" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
      )}
    </div>
  )
}

/** Pin the current results as a baseline [FR-UI-10]; charts then draw it dashed and tiles show deltas. */
function BaselineControls({ scenarioName }: { scenarioName: string }) {
  const baseline = useConsole((s) => s.baseline)
  const result = useConsole((s) => s.result)
  const set = useConsole((s) => s.set)
  return (
    <span className="ml-auto flex items-center gap-1 text-xs">
      {baseline && <span className="text-muted-foreground">Baseline: {baseline.label}</span>}
      <Button
        size="xs"
        variant="outline"
        disabled={!result || result.preview}
        onClick={() => pinBaseline(scenarioName)}
      >
        Pin baseline
      </Button>
      {baseline && (
        <Button size="xs" variant="ghost" onClick={() => set({ baseline: null })}>
          Clear
        </Button>
      )}
    </span>
  )
}
