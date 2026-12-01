import { Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChartFrame, compactMoney, fullMoney } from '@/app/components/charts/ChartFrame.tsx'
import { AXIS } from '@/app/components/charts/reportCharts.tsx'
import { SelectField } from '@/app/components/fields.tsx'
import { isHouseGoal } from '@/engine/goals/kinds/house.ts'
import {
  breakEvenYear,
  inputsFromGoal,
  pairIds,
  rentVsBuy,
  rentVsBuyFile,
  rentVsBuySensitivity,
} from '@/engine/goals/rentVsBuy.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { fanSummary } from '@/engine/recommend/fan.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useActiveScenario, useEffectiveFile } from '@/state/scenario.ts'
import { getPool } from '@/worker/browserPool.ts'
import { runDetail } from '@/worker/monteCarloClient.ts'
import { PageHeader } from '../PageHeader.tsx'

// Rent vs. buy [FR-GOAL-41, D: OQ-BLD-8, D: OQ-BLD-38, RPT-BLD-10]: a house goal against continuing to rent. The full
// plan runs as a pair of scenarios (buy: the plan; rent: without the purchase) through the engine and Monte Carlo,
// taxes included; the quick comparison uses fixed returns, with the break-even year's sensitivity.

type Series = { year: number; value: number }[]

export function RentVsBuyPage() {
  const s = useActiveScenario()
  const file = useEffectiveFile()
  const scenarioId = useDocument((x) => x.activeScenarioId)
  const houses = s?.goals.filter((g) => g.kind === 'house' && isHouseGoal(g)) ?? []
  const [picked, setPicked] = useState<string>('')
  const goalId = picked || houses[0]?.id || ''
  const inputs = useMemo(() => (s && goalId ? inputsFromGoal(s, goalId) : null), [s, goalId])
  const quick = useMemo(() => (inputs ? rentVsBuy(inputs) : null), [inputs])
  const sens = useMemo(() => (inputs ? rentVsBuySensitivity(inputs) : []), [inputs])
  const [full, setFull] = useState<{ buy: Series; rent: Series; from: number } | null>(null)
  const [running, setRunning] = useState(false)
  useEffect(() => {
    if (!file || !scenarioId || !goalId) return
    const ac = new AbortController()
    setRunning(true)
    const timer = setTimeout(async () => {
      try {
        const pair = rentVsBuyFile(file, scenarioId, goalId)
        const ids = pairIds(scenarioId)
        const median = async (id: string): Promise<Series> => {
          const prep = prepare(pair, id)
          const d = await runDetail(getPool(), pair, id, fraKey(prep), {
            paths: Math.min(500, prep.scenario.simulation.paths),
            seed: prep.scenario.simulation.seed,
            signal: ac.signal,
          })
          return fanSummary(d.netWorth, d.paths, d.years, prep.baseYear).map((p) => ({ year: p.year, value: p.p50 }))
        }
        const buy = await median(ids.buy)
        const rent = await median(ids.rent)
        const g = file.scenarios.find((x) => x.id === scenarioId)?.goals.find((x) => x.id === goalId)
        setFull({ buy, rent, from: Number(g?.date?.slice(0, 4) ?? buy[0]?.year ?? 0) })
        setRunning(false)
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) setRunning(false)
      }
    }, 400)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
  }, [file, scenarioId, goalId])

  if (!s) return null
  if (houses.length === 0)
    return (
      <div className="grid max-w-5xl gap-3 p-4">
        <PageHeader title="Rent vs. buy" />
        <p className="text-muted-foreground text-sm">
          Add a house purchase on the{' '}
          <Link to="/goals" className="text-brand hover:underline">
            Goals
          </Link>{' '}
          page to compare it with renting.
        </p>
      </div>
    )
  const fullBreakEven = full ? breakEvenYear(full.buy, full.rent, full.from) : null
  const data = full
    ? full.buy.map((b) => ({ year: b.year, buy: b.value, rent: full.rent.find((r) => r.year === b.year)?.value }))
    : []
  const until = (full?.from ?? 0) + 30
  return (
    <div className="grid max-w-5xl gap-4 p-4">
      <PageHeader
        title="Rent vs. buy"
        description="Your plan with the purchase against the same plan renting instead, with the down payment left invested."
      />
      {houses.length > 1 && (
        <div className="w-64">
          <SelectField
            label="House goal"
            tip="The house purchase to compare with renting."
            value={goalId}
            options={houses.map((h) => ({ value: h.id, label: h.name }))}
            onChange={setPicked}
          />
        </div>
      )}
      <section aria-label="Full plan" className="grid gap-2 rounded-lg border p-3">
        <h2 className="font-semibold text-sm">Your whole plan, with taxes (median of the outcomes)</h2>
        <p className="text-sm" data-testid="rvb-full-break-even">
          {running && !full
            ? 'Running both plans…'
            : full
              ? fullBreakEven === null
                ? 'Buying doesn’t catch up with renting within the plan.'
                : `Buying is ahead from ${fullBreakEven}.`
              : ''}
        </p>
        {full && (
          <ChartFrame
            title="Net worth, buy vs. rent (today’s $)"
            legend={[
              { label: 'Buy', color: 'var(--chart-1)' },
              { label: 'Rent', color: 'var(--chart-3)' },
            ]}
            table={{
              columns: ['Year', 'Buy', 'Rent'],
              rows: data
                .filter((d) => d.year <= until)
                .map((d) => [d.year, fullMoney(d.buy), d.rent === undefined ? '' : fullMoney(d.rent)]),
            }}
          >
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={data.filter((d) => d.year <= until)} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} stroke="var(--grid-line)" />
                <XAxis dataKey="year" tick={AXIS} stroke="var(--grid-line)" />
                <YAxis tick={AXIS} tickFormatter={compactMoney} width={56} stroke="var(--grid-line)" />
                <Tooltip formatter={(v) => fullMoney(Number(v))} contentStyle={{ fontSize: 11 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {fullBreakEven !== null && <ReferenceLine x={fullBreakEven} stroke="var(--muted-foreground)" />}
                <Line dataKey="buy" name="Buy" stroke="var(--chart-1)" dot={false} isAnimationActive={false} />
                <Line dataKey="rent" name="Rent" stroke="var(--chart-3)" dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartFrame>
        )}
      </section>
      {quick && inputs && (
        <section aria-label="Quick comparison" className="grid gap-2 rounded-lg border p-3">
          <h2 className="font-semibold text-sm">Quick comparison: fixed returns, no taxes</h2>
          <p className="text-sm" data-testid="rvb-quick-break-even">
            {quick.breakEven === null
              ? 'Buying doesn’t catch up within 30 years.'
              : `Buying is ahead after ${quick.breakEven} year${quick.breakEven === 1 ? '' : 's'}.`}
          </p>
          <p className="text-muted-foreground text-xs">
            Home appreciation {(inputs.appreciation * 100).toFixed(1)}%, rent growth{' '}
            {(inputs.rentGrowth * 100).toFixed(1)}
            %, investments {(inputs.investReturn * 100).toFixed(1)}% a year. Whichever side pays less invests the
            difference.
          </p>
          <table className="w-fit text-xs" aria-label="Sensitivity">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="pr-4">Change</th>
                <th>Break-even (years)</th>
              </tr>
            </thead>
            <tbody>
              {sens.map((x) => (
                <tr key={`${x.factor}${x.change}`}>
                  <td className="pr-4">
                    {x.label} {x.change > 0 ? '+1' : '−1'} point
                  </td>
                  <td className="font-mono">{x.breakEven ?? 'not within 30'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
