import { Link } from '@tanstack/react-router'
import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartFrame, compactMoney, fullMoney } from '@/app/components/charts/ChartFrame.tsx'
import { AXIS } from '@/app/components/charts/reportCharts.tsx'
import { HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { selfEmploymentTax } from '@/engine/building/selfEmployment.ts'
import { projectProfit } from '@/engine/building/wages.ts'
import { WATERFALL_STEPS } from '@/engine/building/waterfall.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { cn } from '@/lib/utils'
import { useEffectivePrepared } from '@/state/scenario.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { PageHeader } from '../PageHeader.tsx'

// Building Years › Saving and limits [RPT-BLD-3, RPT-BLD-8, RPT-BLD-11, FR-RPT-8]: on the plan's mean path, where
// each working year's surplus goes by waterfall step, each adult's use of the deferral, IRA and HSA limits, and each
// business's projected profit with its self-employment tax.

const STEP_LABEL: Record<string, string> = {
  match: 'Employer match',
  pledges: 'Giving pledges',
  'emergency-month': 'Emergency fund (1 month)',
  'high-rate-debt': 'High-rate debt',
  'emergency-full': 'Emergency fund (full)',
  hsa: 'HSA',
  retirement: 'Retirement target',
  'must-have-goals': 'Must-have goals',
  'nice-to-have-goals': 'Nice-to-have goals',
  'extra-mortgage': 'Extra mortgage principal',
  taxable: 'Taxable investing',
}
const COLORS = Array.from({ length: 11 }, (_, i) => `var(--series-${(i % 7) + 1})`)
const KIND: Record<string, string> = { deferral: '401(k) deferrals', ira: 'IRA', hsa: 'HSA' }

export function SavingReportsPage() {
  const prep = useEffectivePrepared()
  const dollars = useSettings((s) => s.dollars)
  const rows = useMemo(() => (prep ? runDeterministic(prep, fraKey(prep)).rows! : []), [prep])
  if (!prep) return null
  const k = (price: number) => (dollars === 'real' ? 1 / price : 1)
  const working = rows.filter((r) => r.allocations)
  const steps = WATERFALL_STEPS.filter((s) => working.some((r) => (r.allocations?.[s] ?? 0) > 1))
  const alloc = working.map((r) => ({
    year: r.year,
    ...Object.fromEntries(steps.map((s) => [s, (r.allocations?.[s] ?? 0) * k(r.price)])),
  })) as Record<string, number>[]
  const name = (p: 0 | 1) => prep.people[p].name || `Person ${p + 1}`
  const limitKeys = [...new Set(working.flatMap((r) => (r.limits ?? []).map((l) => `${l.person}|${l.kind}`)))]
  // Self-employment: each business's projected profit, and the year's SE tax on the mean path.
  const businesses = (['person1', 'person2'] as const).flatMap((key, p) =>
    prep.scenario.work[key].businesses.map((b) => ({ p: p as 0 | 1, key, b })),
  )
  const a = prep.scenario.assumptions
  const unit = dollars === 'real' ? 'today’s $' : 'nominal $'
  return (
    <div className="grid max-w-6xl gap-4 p-4">
      <PageHeader
        title="Saving and limits"
        description={`On the plan’s mean path, in ${unit}: where each working year’s surplus goes, how much of each limit is used, and self-employment.`}
      />
      {working.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          These reports need pay in the work model (Setup ›{' '}
          <Link to="/setup/work" className="text-brand hover:underline">
            Work
          </Link>
          ).
        </p>
      ) : (
        <>
          <ChartFrame
            title="Allocation by year (where the surplus goes)"
            legend={steps.map((s, i) => ({ label: STEP_LABEL[s]!, color: COLORS[i]!, band: true }))}
            table={{
              columns: ['Year', ...steps.map((s) => STEP_LABEL[s]!)],
              rows: alloc.map((d) => [d.year!, ...steps.map((s) => fullMoney(d[s] ?? 0))]),
            }}
            note="Includes the employer’s match on the waterfall’s extra deferrals."
          >
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={alloc} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} stroke="var(--grid-line)" />
                <XAxis dataKey="year" tick={AXIS} stroke="var(--grid-line)" />
                <YAxis tick={AXIS} tickFormatter={compactMoney} width={56} stroke="var(--grid-line)" />
                <Tooltip formatter={(v) => fullMoney(Number(v))} contentStyle={{ fontSize: 11 }} />
                {steps.map((s, i) => (
                  <Bar
                    key={s}
                    dataKey={s}
                    name={STEP_LABEL[s]}
                    stackId="a"
                    fill={COLORS[i]}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </ChartFrame>
          <section aria-label="Contributions and limits" className="grid gap-2 overflow-auto rounded-lg border p-3">
            <h2 className="font-semibold text-sm">Contributions and limits</h2>
            <table className={cn(TABLE.compact, 'w-max')}>
              <thead>
                <tr className={HEAD_ROW}>
                  <th className={thClass('compact')}>Year</th>
                  {limitKeys.map((key) => {
                    const [p, kind] = key.split('|') as [string, string]
                    return (
                      <th key={key} className={thClass('compact', true)}>
                        {name(Number(p) as 0 | 1)}: {KIND[kind]}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {working.map((r) => (
                  <tr key={r.year} className={ROW.compact}>
                    <td className={tdClass('compact')}>{r.year}</td>
                    {limitKeys.map((key) => {
                      const l = r.limits?.find((x) => `${x.person}|${x.kind}` === key)
                      return (
                        <td key={key} className={tdClass('compact', true)}>
                          {l ? `${fullMoney(l.used * k(r.price))} of ${fullMoney(l.limit * k(r.price))}` : '—'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
      {businesses.length > 0 && (
        <section aria-label="Self-employment" className="grid gap-2 overflow-auto rounded-lg border p-3">
          <h2 className="font-semibold text-sm">Self-employment</h2>
          <table className={cn(TABLE.compact, 'w-max')}>
            <thead>
              <tr className={HEAD_ROW}>
                <th className={thClass('compact')}>Year</th>
                {businesses.map((x) => (
                  <th key={`${x.key}${x.b.label}`} className={thClass('compact', true)}>
                    {x.b.label} ({name(x.p)})
                  </th>
                ))}
                <th className={thClass('compact', true)}>Self-employment tax</th>
                <th className={thClass('compact', true)}>All income tax (the engine’s estimate)</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((r) => r.earnings > 0)
                .map((r) => {
                  const profit = businesses.map(
                    (x) =>
                      projectProfit(
                        { ...prep.scenario.work[x.key], businesses: [x.b] },
                        prep.baseYM,
                        r.year,
                        a.inflation.mean,
                        a.realWageGrowth,
                      ).find((y) => y.year === r.year)?.wages ?? 0,
                  )
                  const se = ([0, 1] as const).reduce<number>((t, p) => {
                    const own = prep.people[p].earnings.find((e) => e.year === r.year)
                    if (!own || own.selfEmployment <= 0) return t
                    return (
                      t +
                      selfEmploymentTax(
                        own.selfEmployment,
                        own.wages,
                        prep.taxableMaxByYear[r.year - prep.baseYear]!,
                        r.status,
                      ).seTax
                    )
                  }, 0)
                  return (
                    <tr key={r.year} className={ROW.compact}>
                      <td className={tdClass('compact')}>{r.year}</td>
                      {profit.map((v, i) => (
                        <td key={businesses[i]!.b.label} className={tdClass('compact', true)}>
                          {fullMoney(v * k(r.price))}
                        </td>
                      ))}
                      <td className={tdClass('compact', true)}>{fullMoney(se * k(r.price))}</td>
                      <td className={tdClass('compact', true)}>
                        {fullMoney((r.federalTax + r.stateTax) * k(r.price))}
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
          <p className="text-muted-foreground text-xs">
            Quarterly estimated payments, with safe-harbor amounts, are budget lines:{' '}
            <Link to="/next-year" className="text-brand hover:underline">
              Next Year
            </Link>
            .
          </p>
        </section>
      )}
    </div>
  )
}
