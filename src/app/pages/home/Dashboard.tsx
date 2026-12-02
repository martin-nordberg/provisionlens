import { useMemo, useState } from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { useLedger, useRangeTotals } from '@/app/components/report/useReport.ts'
import { DashboardTemplate, Tile } from '@/app/components/templates/templates.tsx'
import { Button } from '@/components/ui/button'
import { expandBudget } from '@/engine/budget/expand.ts'
import { STATUS_LABEL, statusOf } from '@/engine/goals/report.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { federalRules, medicareRules, ssaRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { netWorthRanges, netWorthSeries } from '@/ledger/reports/charts.ts'
import { columnAmounts } from '@/ledger/reports/grouping.ts'
import { recentMonths } from '@/ledger/reports/multiPeriod.ts'
import { validateRoles } from '@/ledger/roles/validate.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents } from '@/lib/format.ts'
import { useConsole } from '@/state/consoleStore.ts'
import { useEffectivePrepared } from '@/state/scenario.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { useGoalResults } from '../goals/useGoalRunner.ts'
import { useReviewCount } from '../past/reports/LedgerLists.tsx'

// The Home dashboard [FR-UI-34, D: OQ-UI-2]: a fixed set of tiles, each shown or hidden (kept in this browser): net
// worth and its trend, this year's budget to date, each goal's status, retirement readiness, and what needs
// attention (review items, role-map gaps, rule tables to update). Each tile opens its page.

export const TILES = [
  { id: 'net-worth', label: 'Net worth' },
  { id: 'budget', label: 'This year’s budget' },
  { id: 'goals', label: 'Goals' },
  { id: 'retirement', label: 'Retirement readiness' },
  { id: 'attention', label: 'Needs attention' },
] as const
type TileId = (typeof TILES)[number]['id']

const KEY = 'plens-home-tiles'
function readHidden(): Set<TileId> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as TileId[])
  } catch {
    return new Set()
  }
}

export function Dashboard() {
  const [hidden, setHidden] = useState<Set<TileId>>(readHidden)
  const [customize, setCustomize] = useState(false)
  const toggle = (id: TileId) => {
    const next = new Set(hidden)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setHidden(next)
    try {
      localStorage.setItem(KEY, JSON.stringify([...next]))
    } catch {
      // Private windows may refuse storage; the choice lasts for this visit.
    }
  }
  const shown = (id: TileId) => !hidden.has(id)
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" className="ml-auto h-6 text-xs" onClick={() => setCustomize(!customize)}>
          {customize ? 'Done' : 'Customize tiles'}
        </Button>
      </div>
      {customize && (
        <fieldset className="flex flex-wrap gap-3 rounded border p-2 text-xs" aria-label="Tiles shown">
          {TILES.map((t) => (
            <label key={t.id} className="flex items-center gap-1">
              <input type="checkbox" checked={shown(t.id)} onChange={() => toggle(t.id)} />
              {t.label}
            </label>
          ))}
        </fieldset>
      )}
      <DashboardTemplate>
        {shown('net-worth') && <NetWorthTile />}
        {shown('budget') && <BudgetTile />}
        {shown('goals') && <GoalsTile />}
        {shown('retirement') && <RetirementTile />}
        {shown('attention') && <AttentionTile />}
      </DashboardTemplate>
    </div>
  )
}

function NetWorthTile() {
  const ledger = useLedger()
  const today = todayIso()
  const months = useMemo(() => recentMonths(12, today), [today])
  const totals = useRangeTotals(netWorthRanges(months))
  const series = useMemo(
    () => (totals ? netWorthSeries(totals, ledger.accounts, months) : []),
    [totals, ledger.accounts, months],
  )
  const now = series.at(-1)?.netWorth
  const yearAgo = series[0]?.netWorth
  return (
    <Tile
      title="Net worth"
      value={now === undefined ? '…' : formatCents(now)}
      note={
        <>
          {now !== undefined && yearAgo !== undefined && (
            <span>
              {now >= yearAgo ? '+' : '−'}
              {formatCents(Math.abs(now - yearAgo))} over the year
            </span>
          )}
          {series.length > 1 && (
            <span className="block h-8" role="img" aria-label="Net worth over the last twelve months">
              <ResponsiveContainer width="100%" height={32}>
                <LineChart data={series}>
                  <Line dataKey="netWorth" stroke="var(--chart-1)" dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </span>
          )}
        </>
      }
      to="/past/net-worth"
    />
  )
}

function BudgetTile() {
  const client = getStoreClient()
  const ledger = useLedger()
  const today = todayIso()
  const year = Number(today.slice(0, 4))
  const budgets = useStoreQuery(client, 'budgets', 'findBudgetsAll').data
  const lines = useStoreQuery(client, 'budgetLines', 'findBudgetLinesAll').data
  const totals = useRangeTotals([{ start: `${year}-01-01`, end: today }])
  const budget = budgets?.find((b) => b.year === year)
  if (!budget || !lines)
    return (
      <Tile
        title="This year’s budget"
        value="No budget"
        note="Start one in Next Year’s budget editor."
        to="/next-year"
      />
    )
  const type = new Map<string, string>([
    ...ledger.accounts.map((a) => [a.id as string, a.acctType as string] as const),
    ...ledger.categories.map((c) => [c.id as string, c.acctType as string] as const),
  ])
  const role = new Map(ledger.accounts.map((a) => [a.id as string, a.role as string]))
  const own = lines.filter((l) => l.bdgtId === budget.id).map((l) => ({ ...l, id: l.id as string }))
  const { occurrences } = expandBudget(own, year, { profiles: budget.profiles, roles: role })
  let budgeted = 0
  for (const o of occurrences) {
    const t = type.get(o.acctId ?? o.acctCtgId ?? '')
    if (t === 'EXPENSE' && o.date <= today) budgeted += o.amount
  }
  let spent = 0
  for (const [id, [v = 0]] of columnAmounts(totals ?? [], ledger.accounts, 1))
    if (type.get(id) === 'EXPENSE') spent += v
  return (
    <Tile
      title="This year’s budget"
      value={totals ? `${formatCents(spent)} spent` : '…'}
      note={`of ${formatCents(budgeted)} budgeted to date${spent > budgeted ? ' (over)' : ''}`}
      to="/this-year"
    />
  )
}

function GoalsTile() {
  const prep = useEffectivePrepared()
  const detail = useGoalResults((s) => s.detail)
  const counts = useMemo(() => {
    if (!prep || prep.goals.length === 0) return null
    const c = { 'on-track': 0, 'at-risk': 0, 'off-track': 0 }
    // From the last goals run when it matches, otherwise the plan's mean path (paid in full or not).
    if (detail && detail.goals.count === prep.goals.length) {
      for (const g of prep.goals) {
        let paid = 0
        for (let p = 0; p < detail.paths; p++) paid += detail.goals.paid[p * prep.goals.length + g.index]!
        c[statusOf(paid / detail.paths)]++
      }
    } else {
      const o = runDeterministic(prep, fraKey(prep), false).summary.goals
      for (const g of prep.goals) c[o?.paidInFull[g.index] ? 'on-track' : 'off-track']++
    }
    return c
  }, [prep, detail])
  if (!counts) return <Tile title="Goals" value="No goals yet" note="Add what you’re saving for." to="/goals" />
  return (
    <Tile
      title="Goals"
      value={`${counts['on-track']} on track`}
      note={`${counts['at-risk']} ${STATUS_LABEL['at-risk'].toLowerCase()}, ${counts['off-track']} ${STATUS_LABEL['off-track'].toLowerCase()}`}
      to="/goals"
    />
  )
}

function RetirementTile() {
  const result = useConsole((s) => s.result)
  const best = result?.recommendation?.best
  return (
    <Tile
      title="Retirement readiness"
      value={best ? `${Math.round(best.successProb * 100)}% success` : '—'}
      note={
        best
          ? 'From the last Console run. Earliest retirement ages are on their own page.'
          : 'Open the Console to simulate the plan.'
      }
      to={best ? '/building/retirement-date' : '/retiring/console'}
    />
  )
}

function AttentionTile() {
  const review = useReviewCount()
  const { accounts } = useLedger()
  const prep = useEffectivePrepared()
  const roleProblems = validateRoles(
    accounts.map((a) => ({
      id: a.id as string,
      name: a.name as string,
      acctType: a.acctType,
      role: a.role as string,
      attrs: (a.roleAttrs ?? {}) as never,
    })),
    {
      adults: prep?.people[1].present ? 2 : 1,
      stateIncomeTax: (prep?.scenario ? prep.stateByYear[0]?.code : 'SC') === 'SC',
    },
  ).length
  const year = Number(todayIso().slice(0, 4)) + 1
  const stale = [federalRules.latestYear, medicareRules.latestYear, ssaRules.latestColaYear].filter(
    (y) => y < year,
  ).length
  const total = review + roleProblems + stale
  return (
    <Tile
      title="Needs attention"
      value={<span data-testid="review-count">{review}</span>}
      note={
        total === review && review === 0
          ? 'Nothing needs a look.'
          : `${review} to review, ${roleProblems} role-map gap(s), ${stale} rule table(s) projected for ${year}.`
      }
      to={review > 0 ? '/past/review' : roleProblems > 0 ? '/setup/roles' : '/past/review'}
    />
  )
}
