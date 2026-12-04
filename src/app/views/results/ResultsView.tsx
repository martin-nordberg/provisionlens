import { Link } from '@tanstack/react-router'
import { Download } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ExplainDialog, type ExplainState } from '@/app/components/ExplainDialog.tsx'
import { SelectField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { formatCurrency } from '@/app/components/grid/parse.ts'
import { ACTIVE_TOGGLE, TOGGLE_GROUP } from '@/app/components/toggleStyle.ts'
import { TIPS } from '@/app/tips.ts'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatYM } from '@/engine/core/dates.ts'
import { explainValue } from '@/engine/explain/explain.ts'
import type { YearTrace } from '@/engine/explain/trace.ts'
import { describeClaim, fraKey, leadClaim } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import type { YearRow } from '@/engine/sim/path.ts'
import { useConsole } from '@/state/consoleStore.ts'
import { useEffectivePrepared } from '@/state/scenario.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { crop, handOffYear, hasWorkingYears, phaseRange } from '../console/phase.ts'
import { SensitivityPanel } from './SensitivityPanel.tsx'
import { type ResultsPhase, retirementSummary, scheduleColumns, toCsv, yearColumns } from './yearTable.ts'

export function DollarsToggle() {
  const dollars = useSettings((s) => s.dollars)
  const set = useSettings((s) => s.set)
  return (
    <ToggleGroup
      type="single"
      size="sm"
      className={TOGGLE_GROUP}
      value={dollars}
      onValueChange={(v) => v && set({ dollars: v as 'real' | 'nominal' })}
      aria-label="Dollars"
    >
      <ToggleGroupItem value="real" className={ACTIVE_TOGGLE}>
        Today's $
      </ToggleGroupItem>
      <ToggleGroupItem value="nominal" className={ACTIVE_TOGGLE}>
        Nominal $
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

/**
 * Results view [FR-OUT-4, FR-OUT-7, D: OQ-UI-16]: the deterministic year-by-year table for one phase. Retiring Years
 * shows retirement for a chosen claiming date; Building Years shows the working years, claiming as the Console
 * recommends. The hand-off year is in both, marked; a plan without working years shows its whole timeline under
 * Retiring Years.
 */
export function ResultsView({ phase }: { phase: ResultsPhase }) {
  const prepNow = useEffectivePrepared()
  const prep = useDeferredValue(prepNow)
  const dollars = useSettings((s) => s.dollars)
  const real = dollars === 'real'
  const [claimSel, setClaim] = useState<number | null>(null)
  const recommended = useConsole((s) => s.result?.recommendation?.best.claim ?? null)
  const building = phase === 'working'

  const fra = prep && (prep.candidates.find((c) => c >= fraKey(prep)) ?? prep.candidates.at(-1))
  // Building Years claims as the Console recommends, or at full retirement age until it has [D: OQ-UI-16].
  const useRecommended = building && recommended !== null && !!prep?.candidates.includes(recommended)
  const claim =
    prep &&
    (building
      ? useRecommended
        ? recommended
        : fra
      : claimSel !== null && prep.candidates.includes(claimSel)
        ? claimSel
        : fra)
  const result = useMemo(
    () => (prep && claim !== undefined && claim !== null ? runDeterministic(prep, claim) : null),
    [prep, claim],
  )
  const [table, setTable] = useState<'years' | 'schedule' | 'sensitivity'>('years')
  const shownTable = building ? 'years' : table
  const [explain, setExplain] = useState<ExplainState>(null)
  const hand = prep && hasWorkingYears(prep) ? handOffYear(prep) : null
  const cols = useMemo(
    () =>
      prep
        ? shownTable === 'years'
          ? yearColumns(prep.accounts, { phase, handOff: hand })
          : scheduleColumns(prep.accounts, hand)
        : [],
    [prep, shownTable, phase, hand],
  )

  if (!prep) return <p className="p-4 text-muted-foreground">The household could not be prepared; check Setup.</p>
  if (building && !hasWorkingYears(prep)) {
    return (
      <p className="p-4 text-muted-foreground text-sm">
        Nobody in this plan has working years ahead (no pay or business in Setup › Work), so everything is in{' '}
        <Link to="/retiring/results" className="text-foreground underline">
          Retiring Years › Results
        </Link>
        .
      </p>
    )
  }
  if (prep.candidates.length === 0 || claim === undefined || claim === null) {
    return <p className="p-4 text-muted-foreground">No claiming dates remain (nobody has a claim to choose).</p>
  }
  const range = phaseRange(prep, phase)
  const rows = crop(result?.rows ?? [], range)
  const gridCols: GridColumn<YearRow>[] = cols.map((c) => ({
    id: c.id,
    header: c.header,
    type: c.money ? 'currency' : 'text',
    width: c.money ? 104 : c.id === 'year' ? 56 : c.id === 'ages' && hand !== null ? 112 : 64,
    readOnly: true,
    get: (r) => {
      const v = c.value(r)
      return c.money && typeof v === 'number' ? (real ? v / r.price : v) : String(v)
    },
    set: (r) => r,
  }))
  // Retirement's tiles cover retirement only, once there are working years before it.
  const s = result && (range ? retirementSummary(result.summary, rows) : result.summary)
  const inRetirement = range ? ' in retirement' : ''
  const exportCsv = () => {
    const blob = new Blob([toCsv(rows, cols, real)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    const name = prep.scenario.name.replace(/\W+/g, '-')
    a.download = building
      ? `${name}-working-years-${dollars}.csv`
      : `${name}-${formatYM(leadClaim(prep, claim))}-${dollars}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <div className="grid gap-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        {!building && (
          <SelectField
            label="Claiming date"
            tip={TIPS['view.resultsClaim']}
            value={claim}
            options={prep.candidates.map((c) => ({
              value: c,
              label: describeClaim(prep, c),
            }))}
            onChange={(v) => setClaim(v)}
            className="w-64"
          />
        )}
        <DollarsToggle />
        {!building && (
          <>
            <Separator orientation="vertical" className="data-vertical:h-7 data-vertical:self-end" />
            <ToggleGroup
              type="single"
              size="sm"
              className={TOGGLE_GROUP}
              value={table}
              onValueChange={(v) => v && setTable(v as 'years' | 'schedule' | 'sensitivity')}
              aria-label="Table"
            >
              <ToggleGroupItem value="years" className={ACTIVE_TOGGLE}>
                Year table
              </ToggleGroupItem>
              <ToggleGroupItem value="schedule" className={ACTIVE_TOGGLE}>
                Withdrawal schedule
              </ToggleGroupItem>
              <ToggleGroupItem value="sensitivity" className={ACTIVE_TOGGLE}>
                Sensitivity
              </ToggleGroupItem>
            </ToggleGroup>
          </>
        )}
        <Separator orientation="vertical" className="data-vertical:h-7 data-vertical:self-end" />
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <Download /> Export CSV
        </Button>
        <span className="text-muted-foreground text-xs">
          Deterministic path: mean inflation and returns, fixed death ages.
          {building &&
            ` Claiming at ${describeClaim(prep, claim)}, ${useRecommended ? 'as the Console recommends' : 'full retirement age until the Console has a recommendation'}.`}
        </span>
      </div>
      {s && !building && (
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 text-xs" data-testid="path-summary">
          <Stat label="Terminal wealth (today's $, after tax)" value={formatCurrency(s.terminalRealAfterTax)} />
          <Stat label="Lifetime Social Security (today's $)" value={formatCurrency(s.lifetimeSsReal)} />
          <Stat
            label={range ? "Taxes + IRMAA in retirement (today's $)" : "Lifetime taxes + IRMAA (today's $)"}
            value={formatCurrency(s.lifetimeTaxReal)}
          />
          <Stat label={`Lowest liquid balance${inRetirement} (today's $)`} value={formatCurrency(s.minLiquidReal)} />
          <Stat label="Savings depleted" value={s.depletedYear === null ? 'Never' : String(s.depletedYear)} />
        </dl>
      )}
      {shownTable === 'sensitivity' ? (
        <SensitivityPanel prep={prep} />
      ) : (
        <DataGrid
          label="Year-by-year results"
          rows={rows}
          columns={gridCols}
          onChange={() => {}}
          readOnly
          maxHeight={600}
          onCellActivate={(ri, colId) => {
            const year = rows[ri]?.year
            if (year === undefined) return
            // Re-run the same path, capturing that year [FR-UI-14].
            const trace: YearTrace = { year }
            runDeterministic(prep, claim, false, trace)
            const e = trace.data && explainValue(trace.data, colId)
            if (!e) {
              toast.info('No breakdown for this column.')
              return
            }
            setExplain({
              explanation: e,
              price: trace.data!.price,
              source: `Deterministic path, claiming ${describeClaim(prep, claim)}`,
            })
          }}
        />
      )}
      <ExplainDialog state={explain} real={real} onClose={() => setExplain(null)} />
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-mono font-semibold text-sm tabular-nums">{value}</dd>
    </div>
  )
}
