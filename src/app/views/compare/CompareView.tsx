import { useState } from 'react'
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartFrame, compactMoney, fullMoney } from '@/app/components/charts/ChartFrame.tsx'
import { HEAD, HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { CurrentPageHeader } from '@/app/pages/PageHeader.tsx'
import { Button } from '@/components/ui/button'
import { type HouseholdOutputs, householdOutputs } from '@/engine/building/outputs.ts'
import { formatAge } from '@/engine/core/dates.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey, leadClaim } from '@/engine/recommend/claims.ts'
import type { CandidateMetrics } from '@/engine/recommend/metrics.ts'
import type { Recommendation } from '@/engine/recommend/recommend.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { cn } from '@/lib/utils'
import { useEffectiveFile } from '@/state/scenario.ts'
import { getPool } from '@/worker/browserPool.ts'
import { runRecommendation } from '@/worker/monteCarloClient.ts'

const SERIES = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
  'var(--series-7)',
]
const PATHS = 1000

type Row = {
  id: string
  name: string
  metrics: CandidateMetrics[]
  rec: Recommendation | null
  ageOf: (c: number) => number
  /** The working years' outputs on the mean path, and the plan's goals [RPT-LIFE-4]. */
  outputs: HouseholdOutputs
  goals: number
}

/** Compare scenarios [FR-UI-2]: a metrics table (one column per scenario) and overlaid claim-age curves. */
export function CompareView() {
  const file = useEffectiveFile()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!file) return null

  const run = async () => {
    setProgress(0)
    setError(null)
    try {
      const out: Row[] = []
      for (const [i, s] of file.scenarios.entries()) {
        const prep = prepare(file, s.id)
        if (prep.candidates.length === 0) continue
        const r = await runRecommendation(getPool(), file, s.id, {
          paths: Math.min(PATHS, s.simulation.paths),
          seed: s.simulation.seed,
          candidates: prep.candidates,
          fra: fraKey(prep),
          objective: { ...s.objective, bequestTarget: s.expenses.bequestTarget },
          refine: false,
          onProgress: (f) => setProgress((i + f) / file.scenarios.length),
        })
        out.push({
          id: s.id,
          name: s.name,
          metrics: r.metrics,
          rec: r.recommendation,
          ageOf: (c) => prep.people[prep.claimant ?? 0].age.ageAt(leadClaim(prep, c)),
          outputs: householdOutputs(runDeterministic(prep, r.recommendation?.best.claim ?? fraKey(prep)).rows!),
          goals: prep.goals.length,
        })
      }
      setRows(out)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setProgress(null)
    }
  }

  const metricRows: [string, (r: Row) => string][] = [
    [
      'Recommended claim age',
      (r) => (r.rec ? formatAge(r.ageOf(r.rec.best.claim)) + (r.rec.floorsMet ? '' : ' *') : '—'),
    ],
    ['Median estate (today’s $)', (r) => (r.rec ? fullMoney(r.rec.best.terminal.p50) : '—')],
    ['10th-percentile estate', (r) => (r.rec ? fullMoney(r.rec.best.terminal.p10) : '—')],
    ['Success probability', (r) => (r.rec ? `${Math.round(r.rec.best.successProb * 100)}%` : '—')],
    ['PV of Social Security', (r) => (r.rec ? fullMoney(r.rec.best.pvSs) : '—')],
    ['Lifetime tax + IRMAA', (r) => (r.rec ? fullMoney(r.rec.best.lifetimeTax) : '—')],
    // Goals and the working years [RPT-LIFE-4].
    ['Goals', (r) => String(r.goals)],
    [
      'Must-haves funded',
      (r) => (r.goals === 0 ? '—' : r.rec ? `${Math.round(r.rec.best.mustHavesProb * 100)}%` : '—'),
    ],
    [
      'Savings rate (working years)',
      (r) => (r.outputs.averageSavingsRate === null ? '—' : `${Math.round(r.outputs.averageSavingsRate * 1000) / 10}%`),
    ],
    [
      'Debt-free',
      (r) =>
        !r.outputs.hadDebt
          ? 'No debt'
          : r.outputs.debtFreeYear === null
            ? 'Not within the plan'
            : String(r.outputs.debtFreeYear),
    ],
    [
      'Net worth at retirement (mean path)',
      (r) => (r.outputs.netWorthAtRetirement === null ? '—' : fullMoney(r.outputs.netWorthAtRetirement)),
    ],
  ]

  // Overlay on claim age in years.
  const ages = [...new Set(rows?.flatMap((r) => r.metrics.map((m) => r.ageOf(m.claim))) ?? [])].sort((a, b) => a - b)
  const data = ages.map((a) => ({
    x: a / 12,
    label: formatAge(a),
    ...Object.fromEntries(
      (rows ?? []).map((r, i) => [`s${i}`, r.metrics.find((m) => r.ageOf(m.claim) === a)?.terminal.p50]),
    ),
  }))

  return (
    <div className="grid gap-4 p-4">
      <CurrentPageHeader />
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => void run()} disabled={progress !== null}>
          {rows ? 'Compare again' : 'Compare scenarios'}
        </Button>
        <span className="text-muted-foreground text-xs">
          {progress !== null
            ? `Running… ${Math.round(progress * 100)}%`
            : `${file.scenarios.length} scenario(s); up to ${PATHS} paths each, what-ifs on the active tab included.`}
        </span>
        {error && <span className="text-destructive text-xs">{error}</span>}
      </div>
      {rows && (
        <>
          <table className={cn(TABLE.report, 'w-max')} data-testid="compare-table">
            <thead className={HEAD.report}>
              <tr className={HEAD_ROW}>
                <th scope="col" className={thClass('report')}>
                  Metric
                </th>
                {rows.map((r) => (
                  <th key={r.id} scope="col" className={thClass('report', true)}>
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metricRows.map(([label, f]) => (
                <tr key={label} className={ROW.report}>
                  <th scope="row" className={cn(tdClass('report'), 'font-normal')}>
                    {label}
                  </th>
                  {rows.map((r) => (
                    <td key={r.id} className={tdClass('report', true)}>
                      {f(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-muted-foreground">
            * no claiming date meets the success floor; highest success shown.
          </p>
          <ChartFrame
            title="Median after-tax estate by claiming age (today's $)"
            legend={rows.slice(0, SERIES.length).map((r, i) => ({ label: r.name, color: SERIES[i]! }))}
            table={{
              columns: ['Claim age', ...rows.map((r) => r.name)],
              rows: data.map((d) => [
                d.label,
                ...rows.map((_, i) => fullMoney(Number((d as Record<string, unknown>)[`s${i}`] ?? 0))),
              ]),
            }}
          >
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} stroke="var(--grid-line)" />
                <XAxis
                  dataKey="x"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v: number) => `${Math.floor(v)}`}
                  tick={{ fontSize: 11 }}
                  stroke="var(--grid-line)"
                />
                <YAxis tickFormatter={compactMoney} width={56} tick={{ fontSize: 11 }} stroke="var(--grid-line)" />
                <Tooltip
                  formatter={(v) => fullMoney(Number(v))}
                  labelFormatter={(v) => `Claim at ${formatAge(Math.round(Number(v) * 12))}`}
                  contentStyle={{ fontSize: 11 }}
                />
                {rows.slice(0, SERIES.length).map((r, i) => (
                  <Line
                    key={r.id}
                    dataKey={`s${i}`}
                    name={r.name}
                    stroke={SERIES[i]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </ChartFrame>
        </>
      )}
    </div>
  )
}
