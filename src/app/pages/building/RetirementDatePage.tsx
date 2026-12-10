import { useEffect, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartFrame } from '@/app/components/charts/ChartFrame.tsx'
import { AXIS } from '@/app/components/charts/reportCharts.tsx'
import { CompactTable } from '@/app/components/table/CompactTable.tsx'
import type { RetirementSearch } from '@/engine/goals/independence.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useActiveScenario, useEffectiveFile } from '@/state/scenario.ts'
import { getPool } from '@/worker/browserPool.ts'
import { PageHeader } from '../PageHeader.tsx'

// Building Years › Earliest retirement [FR-RET-8, D: OQ-BLD-20, RPT-RET-3]: for each adult with pay, the earliest
// retirement date (a year apart, in the planned month) at which the plan succeeds in at least each share of outcomes,
// the other adult keeping their planned date. Searched on the mean path, then confirmed by Monte Carlo.

const THRESHOLDS = [0.7, 0.8, 0.9, 0.95]
const SEARCH_PATHS = 300

export function RetirementDatePage() {
  const s = useActiveScenario()
  const file = useEffectiveFile()
  const scenarioId = useDocument((x) => x.activeScenarioId)
  const [results, setResults] = useState<RetirementSearch[] | null>(null)
  const [running, setRunning] = useState(false)
  // The assembled scenario's pay: the paychecks' when it comes from them (P15.7).
  const work = file?.scenarios.find((x) => x.id === scenarioId)?.work
  const workers =
    s && work
      ? (['person1', 'person2'] as const).filter(
          (k) =>
            (work[k].salary > 0 || work[k].businesses.length > 0) &&
            (k === 'person1' || file?.household.people.person2),
        )
      : []
  const key = workers.join(',')
  useEffect(() => {
    if (!file || !scenarioId || key === '') return
    const ac = new AbortController()
    setRunning(true)
    const sc = file.scenarios.find((x) => x.id === scenarioId)
    const timer = setTimeout(async () => {
      try {
        const out = await Promise.all(
          key.split(',').map((person) =>
            getPool().run(
              'earliestRetirement',
              {
                file,
                scenarioId,
                person: person as 'person1' | 'person2',
                thresholds: THRESHOLDS,
                paths: Math.min(SEARCH_PATHS, sc?.simulation.paths ?? SEARCH_PATHS),
                seed: sc?.simulation.seed ?? 1,
              },
              { signal: ac.signal },
            ),
          ),
        )
        setResults(out)
        setRunning(false)
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) setRunning(false)
      }
    }, 400)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
  }, [file, scenarioId, key])
  if (!s || !file) return null
  const name = (k: 'person1' | 'person2') =>
    (k === 'person1' ? file.household.people.person1.name : file.household.people.person2?.name) ?? k
  return (
    <div className="grid max-w-5xl gap-4 p-4">
      <PageHeader
        title="Earliest retirement"
        description="For each adult, the earliest year to stop working at which the plan succeeds (no savings shortfall, every must-have goal paid) in at least each share of outcomes, with the other adult retiring as planned."
      />
      {workers.length === 0 && (
        <p className="text-muted-foreground text-sm">Enter pay in Setup › Work to search retirement dates.</p>
      )}
      {running && !results && <p className="text-muted-foreground text-sm">Searching…</p>}
      {results?.map((r) => {
        const data = r.results
          .filter((x) => x.date)
          .map((x) => ({ threshold: `${Math.round(x.threshold * 100)}%`, year: Number(x.date!.slice(0, 4)) }))
        return (
          <section
            key={r.person}
            aria-label={`Earliest retirement: ${name(r.person)}`}
            className="grid gap-2 rounded-lg border p-3"
          >
            <h2 className="font-semibold text-sm">
              {name(r.person)}
              {r.planned ? ` (planned: ${r.planned})` : ''}
            </h2>
            <CompactTable
              label={`Earliest dates for ${name(r.person)}`}
              columns={[
                { header: 'Success at least', num: true },
                { header: 'Earliest date' },
                { header: 'Success there', num: true },
              ]}
              rows={r.results.map((x) => ({
                key: String(x.threshold),
                cells: [
                  `${Math.round(x.threshold * 100)}%`,
                  x.date ?? 'not by 70',
                  x.probability === null ? '—' : `${Math.round(x.probability * 100)}%`,
                ],
              }))}
            />
            {data.length > 1 && (
              <ChartFrame
                title="Earliest retirement year by success threshold"
                legend={[{ label: 'Earliest year', color: 'var(--chart-1)' }]}
                table={{ columns: ['Threshold', 'Year'], rows: data.map((d) => [d.threshold, d.year]) }}
              >
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
                    <CartesianGrid vertical={false} stroke="var(--grid-line)" />
                    <XAxis dataKey="threshold" tick={AXIS} stroke="var(--grid-line)" />
                    <YAxis tick={AXIS} domain={['dataMin - 1', 'dataMax + 1']} allowDecimals={false} width={48} />
                    <Tooltip contentStyle={{ fontSize: 11 }} />
                    <Line dataKey="year" stroke="var(--chart-1)" isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </ChartFrame>
            )}
          </section>
        )
      })}
    </div>
  )
}
