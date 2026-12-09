import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartFrame, compactMoney, fullMoney } from '@/app/components/charts/ChartFrame.tsx'
import { AXIS, seriesColor } from '@/app/components/charts/reportCharts.tsx'
import { CompactTable } from '@/app/components/table/CompactTable.tsx'
import { formatYM, parseYM, type YM } from '@/engine/core/dates.ts'
import {
  balancesByYear,
  chosenLoans,
  compareStrategies,
  type DebtFreeSettings,
  extraNeeded,
  mortgagePaydown,
} from '@/engine/goals/debtFree.ts'
import type { PlanScenarioT } from '@/schema/model.ts'

// Debt payoff and mortgage amortization reports [RPT-BLD-4, RPT-BLD-5, FR-GOAL-5, FR-GOAL-6, FR-GOAL-7, FR-GOAL-22],
// on P8.2's loan engine, shared by Building Years › Debt payoff and the debt goals' pages.

const STRATEGY: Record<string, string> = {
  minimum: 'Minimum payments',
  avalanche: 'Highest rate first',
  snowball: 'Smallest balance first',
  targeted: 'Chosen loan first',
}
const when = (m: YM | null) => (m === null ? 'not within 50 years' : formatYM(m))

/** Balance per loan over time under the plan's strategy, and the strategies compared [RPT-BLD-4]. */
export function DebtPayoffReport({
  scenario,
  baseYM,
  settings,
  target,
}: {
  scenario: PlanScenarioT
  baseYM: YM
  settings: DebtFreeSettings
  /** A debt-free goal's target date and the strategy its extra payment is figured for. */
  target?: { date: string; strategy: 'avalanche' | 'snowball' | 'targeted' }
}) {
  const specs = chosenLoans(scenario, settings)
  if (specs.length === 0) return <p className="text-muted-foreground text-sm">No debts to pay off.</p>
  const st = scenario.debtStrategy
  const targetId = st.target ? scenario.debts.find((d) => d.id === st.target || d.label === st.target) : undefined
  const tid = targetId ? (targetId.id ?? targetId.label) : undefined
  const rows = compareStrategies(specs, st.extraMonthly, baseYM, tid)
  const plan = { kind: st.kind, extraMonthly: st.extraMonthly, ...(tid ? { target: tid } : {}) }
  const years = balancesByYear(specs, plan, baseYM)
  const label = (id: string) =>
    id === 'mortgage' ? 'Mortgage' : (scenario.debts.find((d) => (d.id ?? d.label) === id)?.label ?? id)
  const ids = specs.map((s) => s.id)
  const data = years.map((y) => ({ year: y.year, ...y.balances }))
  const needed = target ? extraNeeded(specs, target.strategy, parseYM(target.date), baseYM, tid) : null
  return (
    <div className="grid gap-3">
      {target && (
        <p className="text-sm" data-testid="extra-needed">
          {needed === null
            ? `No extra payment pays these off by ${target.date}.`
            : needed === 0
              ? `Paid off by ${target.date} without any extra payment (${STRATEGY[target.strategy]!.toLowerCase()}).`
              : `An extra $${needed.toLocaleString('en-US')} a month, ${STRATEGY[target.strategy]!.toLowerCase()}, pays these off by ${target.date}.`}
        </p>
      )}
      <CompactTable
        label="Payoff strategies"
        columns={[
          { header: `Strategy (extra $${st.extraMonthly.toLocaleString('en-US')}/month)` },
          { header: 'Debt-free' },
          { header: 'Interest from now', num: true },
        ]}
        rows={rows.map((r) => ({
          key: r.kind,
          emphasis: r.kind === st.kind,
          cells: [
            `${STRATEGY[r.kind]}${r.kind === st.kind ? ' (the plan’s)' : ''}`,
            when(r.payoff),
            fullMoney(r.interest),
          ],
        }))}
      />
      <ChartFrame
        title="Balance per loan (nominal)"
        legend={ids.map((id) => ({ label: label(id), color: seriesColor(id) }))}
        table={{
          columns: ['Year', ...ids.map(label)],
          rows: data.map((d) => [d.year, ...ids.map((id) => fullMoney((d as Record<string, number>)[id] ?? 0))]),
        }}
      >
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--grid-line)" />
            <XAxis dataKey="year" tick={AXIS} stroke="var(--grid-line)" />
            <YAxis tick={AXIS} tickFormatter={compactMoney} width={56} stroke="var(--grid-line)" />
            <Tooltip formatter={(v) => fullMoney(Number(v))} contentStyle={{ fontSize: 11 }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {ids.map((id) => (
              <Line
                key={id}
                dataKey={id}
                name={label(id)}
                stroke={seriesColor(id)}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </ChartFrame>
    </div>
  )
}

/** The mortgage's schedule with its extra principal, the interest saved, and investing instead [RPT-BLD-5]. */
export function MortgagePaydownReport({
  scenario,
  baseYM,
  investReturn,
}: {
  scenario: PlanScenarioT
  baseYM: YM
  investReturn: number
}) {
  const m = scenario.home?.mortgage
  if (!m) return <p className="text-muted-foreground text-sm">The plan has no mortgage (Setup › Home).</p>
  const r = mortgagePaydown(m, baseYM, investReturn)
  const extra = (m.extraMonthly ?? 0) > 0 || (m.lumpSums?.length ?? 0) > 0
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 text-sm" aria-label="Mortgage paydown">
        <div className="rounded-md border p-2" data-testid="paydown-payoff">
          <dt className="text-[11px] text-muted-foreground">Paid off</dt>
          <dd className="font-mono font-semibold">{when(r.payoff)}</dd>
          {extra && <dd className="text-[11px] text-muted-foreground">without extras: {when(r.basePayoff)}</dd>}
        </div>
        <div className="rounded-md border p-2" data-testid="paydown-saved">
          <dt className="text-[11px] text-muted-foreground">Interest saved</dt>
          <dd className="font-mono font-semibold">{fullMoney(r.interestSaved)}</dd>
        </div>
        {extra && (
          <div className="rounded-md border p-2" data-testid="paydown-invest">
            <dt className="text-[11px] text-muted-foreground">
              At {when(r.basePayoff)}: pay down, then invest / invest instead ({(investReturn * 100).toFixed(1)}%)
            </dt>
            <dd className="font-mono font-semibold">
              {fullMoney(r.payDownThenInvest)} / {fullMoney(r.investInstead)}
            </dd>
          </div>
        )}
      </dl>
      {!extra && (
        <p className="text-muted-foreground text-xs">
          Add extra principal or lump sums to the mortgage to see the interest saved and the comparison with investing.
        </p>
      )}
      <CompactTable
        label="Amortization by year"
        columns={[
          { header: 'Year' },
          { header: 'Interest', num: true },
          { header: 'Principal', num: true },
          { header: 'Balance', num: true },
        ]}
        rows={r.schedule.map((x) => ({
          key: String(x.year),
          cells: [x.year, fullMoney(x.interest), fullMoney(x.principal), fullMoney(x.balance)],
        }))}
      />
    </div>
  )
}
