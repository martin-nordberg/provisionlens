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
import { useEffectivePrepared } from '@/state/scenario.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { SensitivityPanel } from './SensitivityPanel.tsx'
import { scheduleColumns, toCsv, yearColumns } from './yearTable.ts'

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

/** Results view [FR-OUT-4, FR-OUT-7]: deterministic year-by-year table for a chosen claiming date. */
export function ResultsView() {
  const prepNow = useEffectivePrepared()
  const prep = useDeferredValue(prepNow)
  const dollars = useSettings((s) => s.dollars)
  const real = dollars === 'real'
  const [claimSel, setClaim] = useState<number | null>(null)

  const claim =
    prep &&
    (claimSel !== null && prep.candidates.includes(claimSel)
      ? claimSel
      : (prep.candidates.find((c) => c >= fraKey(prep)) ?? prep.candidates.at(-1)))
  const result = useMemo(
    () => (prep && claim !== undefined && claim !== null ? runDeterministic(prep, claim) : null),
    [prep, claim],
  )
  const [table, setTable] = useState<'years' | 'schedule' | 'sensitivity'>('years')
  const [explain, setExplain] = useState<ExplainState>(null)
  const cols = useMemo(
    () => (prep ? (table === 'years' ? yearColumns(prep.accounts) : scheduleColumns(prep.accounts)) : []),
    [prep, table],
  )

  if (!prep) return <p className="p-4 text-muted-foreground">The household could not be prepared; check Setup.</p>
  if (prep.candidates.length === 0 || claim === undefined || claim === null) {
    return <p className="p-4 text-muted-foreground">No claiming dates remain (nobody has a claim to choose).</p>
  }
  const rows = result?.rows ?? []
  const gridCols: GridColumn<YearRow>[] = cols.map((c) => ({
    id: c.id,
    header: c.header,
    type: c.money ? 'currency' : 'text',
    width: c.money ? 104 : c.id === 'year' ? 56 : 64,
    readOnly: true,
    get: (r) => {
      const v = c.value(r)
      return c.money && typeof v === 'number' ? (real ? v / r.price : v) : String(v)
    },
    set: (r) => r,
  }))
  const s = result?.summary
  const exportCsv = () => {
    const blob = new Blob([toCsv(rows, cols, real)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${prep.scenario.name.replace(/\W+/g, '-')}-${formatYM(leadClaim(prep, claim))}-${dollars}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <div className="grid gap-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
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
        <DollarsToggle />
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
        <Separator orientation="vertical" className="data-vertical:h-7 data-vertical:self-end" />
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <Download /> Export CSV
        </Button>
        <span className="text-muted-foreground text-xs">
          Deterministic path: mean inflation and returns, fixed death ages.
        </span>
      </div>
      {s && (
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 text-xs" data-testid="path-summary">
          <Stat label="Terminal wealth (today's $, after tax)" value={formatCurrency(s.terminalRealAfterTax)} />
          <Stat label="Lifetime Social Security (today's $)" value={formatCurrency(s.lifetimeSsReal)} />
          <Stat label="Lifetime taxes + IRMAA (today's $)" value={formatCurrency(s.lifetimeTaxReal)} />
          <Stat label="Lowest liquid balance (today's $)" value={formatCurrency(s.minLiquidReal)} />
          <Stat label="Savings depleted" value={s.depletedYear === null ? 'Never' : String(s.depletedYear)} />
        </dl>
      )}
      {table === 'sensitivity' ? (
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
