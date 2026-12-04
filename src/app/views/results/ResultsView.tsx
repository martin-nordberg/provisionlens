import { Link } from '@tanstack/react-router'
import { Columns3, Download } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ExplainDialog, type ExplainState } from '@/app/components/ExplainDialog.tsx'
import { SelectField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { formatCurrency } from '@/app/components/grid/parse.ts'
import { ACTIVE_TOGGLE, TOGGLE_GROUP } from '@/app/components/toggleStyle.ts'
import { TIPS } from '@/app/tips.ts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatYM } from '@/engine/core/dates.ts'
import { explainValue } from '@/engine/explain/explain.ts'
import type { YearTrace } from '@/engine/explain/trace.ts'
import { readinessByYear } from '@/engine/goals/independence.ts'
import { describeClaim, fraKey, leadClaim } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import type { YearRow } from '@/engine/sim/path.ts'
import { useConsole } from '@/state/consoleStore.ts'
import { useEffectivePrepared } from '@/state/scenario.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { crop, handOffYear, hasWorkingYears, phaseRange } from '../console/phase.ts'
import { SensitivityPanel } from './SensitivityPanel.tsx'
import {
  hasValues,
  limitColumns,
  type ResultsPhase,
  retirementSummary,
  scheduleColumns,
  toCsv,
  type WorkingSummary,
  workingSummary,
  type YearColumn,
  yearColumns,
} from './yearTable.ts'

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
  const [table, setTable] = useState<Table>('years')
  // Each phase has its own tabs; a tab of the other phase falls back to the year table.
  const shownTable: Table = TABLES[phase].some((t) => t.id === table) ? table : 'years'
  const [explain, setExplain] = useState<ExplainState>(null)
  const hiddenGroups = useSettings((s) => s.resultsHiddenGroups)
  const hand = prep && hasWorkingYears(prep) ? handOffYear(prep) : null
  const cols = useMemo(
    () =>
      !prep
        ? []
        : shownTable === 'years'
          ? yearColumns(prep.accounts, {
              phase,
              handOff: hand,
              goals: prep.goals,
              names: [prep.people[0].name, prep.people[1].name],
              readiness: building && hand !== null && result?.rows ? readinessByYear(prep, result.rows, hand) : null,
            })
          : shownTable === 'limits'
            ? limitColumns(result?.rows ?? [], [prep.people[0].name, prep.people[1].name], hand)
            : scheduleColumns(prep.accounts, hand),
    [prep, shownTable, phase, hand, result, building],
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
  // Columns with nothing in these years are hidden [D: OQ-UI-16]; Building Years can hide whole groups too.
  const empty = new Set(cols.filter((c) => !hasValues(c, rows)).map((c) => c.id))
  const shown = cols.filter(
    (c) => !empty.has(c.id) && !(building && shownTable === 'years' && hiddenGroups.includes(c.group)),
  )
  const gridCols: GridColumn<YearRow>[] = shown.map((c) => ({
    id: c.id,
    header: c.header,
    type: c.percent ? 'percent' : c.money ? 'currency' : 'text',
    ...(c.tip ? { tip: c.tip } : {}),
    width: c.money ? 104 : c.id === 'year' ? 56 : c.id === 'ages' && hand !== null ? 112 : 64,
    readOnly: true,
    get: (r) => {
      const v = c.value(r)
      if (c.percent) return typeof v === 'number' ? v : undefined
      return c.money && typeof v === 'number' ? (real ? v / r.price : v) : String(v)
    },
    set: (r) => r,
  }))
  // Retirement's tiles cover retirement only, once there are working years before it.
  const s = result && (range ? retirementSummary(result.summary, rows) : result.summary)
  const inRetirement = range ? ' in retirement' : ''
  const exportCsv = () => {
    const blob = new Blob([toCsv(rows, shown, real)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    const name = prep.scenario.name.replace(/\W+/g, '-')
    a.download = building
      ? `${name}-working-years${shownTable === 'limits' ? '-limits' : ''}-${dollars}.csv`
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
        <Separator orientation="vertical" className="data-vertical:h-7 data-vertical:self-end" />
        <ToggleGroup
          type="single"
          size="sm"
          className={TOGGLE_GROUP}
          value={shownTable}
          onValueChange={(v) => v && setTable(v as Table)}
          aria-label="Table"
        >
          {TABLES[phase].map((t) => (
            <ToggleGroupItem key={t.id} value={t.id} className={ACTIVE_TOGGLE}>
              {t.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Separator orientation="vertical" className="data-vertical:h-7 data-vertical:self-end" />
        {building && shownTable === 'years' && <ColumnsMenu cols={cols} empty={empty} />}
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <Download /> Export CSV
        </Button>
        <span className="text-muted-foreground text-xs">
          Deterministic path: mean inflation and returns, fixed death ages.
          {building &&
            ` Claiming at ${describeClaim(prep, claim)}, ${useRecommended ? 'as the Console recommends' : 'full retirement age until the Console has a recommendation'}.`}
        </span>
      </div>
      {building && result?.rows && <WorkingTiles summary={workingSummary(result.rows, result.summary)} />}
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
            const row = rows[ri]
            if (row === undefined) return
            const year = row.year
            // Columns that add up other values explain from the row itself.
            const own = shown.find((c) => c.id === colId)?.explain?.(row)
            if (own) {
              setExplain({
                explanation: own,
                price: row.price,
                source: `Deterministic path, claiming ${describeClaim(prep, claim)}`,
              })
              return
            }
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

type Table = 'years' | 'limits' | 'schedule' | 'sensitivity'

/** Each Results page's tabs [D: OQ-UI-16]. */
const TABLES: Record<ResultsPhase, { id: Table; label: string }[]> = {
  working: [
    { id: 'years', label: 'Year table' },
    { id: 'limits', label: 'Limits used' },
  ],
  retirement: [
    { id: 'years', label: 'Year table' },
    { id: 'schedule', label: 'Withdrawal schedule' },
    { id: 'sensitivity', label: 'Sensitivity' },
  ],
}

const percentText = (x: number | null) => (x === null ? '—' : `${Math.round(x * 1000) / 10}%`)

/** Building Years' tiles [FR-BLD-5, D: OQ-UI-16]: on the deterministic path, in today's dollars. */
function WorkingTiles({ summary: w }: { summary: WorkingSummary }) {
  const draws = w.drawYears
  return (
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 text-xs" data-testid="working-summary">
      <Stat
        label="Savings rate (first year · working years)"
        value={`${percentText(w.savingsRate)} · ${percentText(w.averageSavingsRate)}`}
      />
      <Stat
        label={`Total saved (today's $), ${formatCurrency(w.employerReal)} from employers`}
        value={formatCurrency(w.totalSavedReal)}
      />
      <Stat
        label="Debt-free"
        value={!w.hadDebt ? 'No debt' : w.debtFreeYear === null ? 'Not in the plan' : String(w.debtFreeYear)}
      />
      <Stat
        label="Net worth at retirement (today's $)"
        value={w.netWorthAtRetirement === null ? '—' : formatCurrency(w.netWorthAtRetirement)}
      />
      <Stat
        label="Years that drew on savings"
        value={
          draws.length === 0 ? 'None' : draws.length <= 3 ? draws.join(', ') : `${draws.length} years, from ${draws[0]}`
        }
      />
      {w.goalsPaid !== null && <Stat label="Goals paid in full" value={`${w.goalsPaid} of ${w.goals}`} />}
    </dl>
  )
}

/** Hides or shows Building Years' column groups; lists the columns hidden for having nothing in these years. */
function ColumnsMenu({ cols, empty }: { cols: YearColumn[]; empty: ReadonlySet<string> }) {
  const hidden = useSettings((s) => s.resultsHiddenGroups)
  const set = useSettings((s) => s.set)
  const groups = [...new Set(cols.map((c) => c.group))].filter((g) => g !== '')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Columns3 /> Columns
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {groups.map((g) => (
          <div key={g}>
            <DropdownMenuCheckboxItem
              checked={!hidden.includes(g)}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(on) =>
                set({ resultsHiddenGroups: on ? hidden.filter((x) => x !== g) : [...hidden, g] })
              }
            >
              {g}
            </DropdownMenuCheckboxItem>
            {cols
              .filter((c) => c.group === g && empty.has(c.id))
              .map((c) => (
                <DropdownMenuItem key={c.id} disabled className="pl-8 text-xs">
                  {c.header} (none in these years)
                </DropdownMenuItem>
              ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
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
