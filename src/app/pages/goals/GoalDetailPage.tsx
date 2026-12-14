import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChartFrame, compactMoney, fullMoney } from '@/app/components/charts/ChartFrame.tsx'
import { AXIS } from '@/app/components/charts/reportCharts.tsx'
import { ExplainDialog, type ExplainState } from '@/app/components/ExplainDialog.tsx'
import { Field, FieldRow, Panel, SelectField, SwitchField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { LedgerValue } from '@/app/components/LedgerValue.tsx'
import { HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { money } from '@/app/views/console/KpiTiles.tsx'
import { personName } from '@/app/views/setup/people.ts'
import { Button } from '@/components/ui/button'
import { parseYM } from '@/engine/core/dates.ts'
import { explainGoalReserve } from '@/engine/explain/plans.ts'
import type { FlexResult } from '@/engine/goals/earliestDate.ts'
import { bunchingComparison } from '@/engine/goals/giving.ts'
import { fiAnalysis } from '@/engine/goals/independence.ts'
import { giftFlags } from '@/engine/goals/kinds/family.ts'
import { repairFunding } from '@/engine/goals/kinds/home.ts'
import { expectedFactor } from '@/engine/goals/model.ts'
import { type GoalStats, requiredContribution, STATUS_LABEL, savedFor } from '@/engine/goals/report.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { fanSummary } from '@/engine/recommend/fan.ts'
import { percentiles } from '@/engine/recommend/metrics.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { formatCents } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import type { GoalT, PlanScenarioT } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'
import {
  updatePlanDebt,
  updateScenario,
  useActiveScenario,
  useEffectiveFile,
  useEffectivePrepared,
  useFile,
  useGoalLedgerViews,
  usePlanAccountRows,
  usePlanDebtRows,
} from '@/state/scenario.ts'
import { getPool } from '@/worker/browserPool.ts'
import { DebtPayoffReport, MortgagePaydownReport } from '../building/DebtReports.tsx'
import { PageHeader } from '../PageHeader.tsx'
import { useGoalStats } from './GoalsPage.tsx'
import { STATUS_CLASS } from './GoalTimeline.tsx'
import { GOAL_KINDS, indexOptions, kindOptions } from './goalKinds.ts'
import { useGoalResults } from './useGoalRunner.ts'

// A goal's page [RPT-BLD-2, FR-BLD-5, FR-UI-24]: its settings, the chance it's fully funded and its status, the
// reserve at its date and over time (median and bands) against its needs, the contribution that keeps it on track,
// and links to the accounts that fund it.

export function GoalDetailPage({ goalId }: { goalId: string }) {
  const s = useActiveScenario()
  const prep = useEffectivePrepared()
  const { stats } = useGoalStats(prep)
  const navigate = useNavigate()
  const goal = s?.goals.find((g) => g.id === goalId)
  if (!s || !prep) return null
  if (!goal)
    return (
      <div className="p-4">
        <PageHeader title="Goal not found" trail={[{ label: 'Goals', href: '/goals' }]} />
        <p className="text-muted-foreground text-sm">This scenario has no such goal.</p>
      </div>
    )
  const eg = prep.goals.find((g) => g.id === goalId) ?? null
  const st = eg ? (stats[eg.index] ?? null) : null
  const update = (recipe: (g: GoalT) => void, label = 'edit goal') =>
    updateScenario((sc) => {
      const g = sc.goals.find((x) => x.id === goalId)
      if (g) recipe(g)
    }, label)
  const required = eg ? requiredContribution(prep, eg) : null
  return (
    <div className="grid max-w-6xl gap-4 p-4">
      <PageHeader
        title={goal.name}
        description={`${GOAL_KINDS[goal.kind].label} · ${goal.importance === 'must' ? 'Must-have' : 'Nice-to-have'}`}
        trail={[{ label: 'Goals', href: '/goals' }]}
        actions={
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              updateScenario((sc) => {
                sc.goals = sc.goals.filter((g) => g.id !== goalId)
              }, 'delete goal')
              void navigate({ to: '/goals' })
            }}
          >
            Delete goal
          </Button>
        }
      />
      {eg ? (
        <Outlook prep={prep} stats={st} required={required} goal={goal} />
      ) : (
        <p className="text-muted-foreground text-sm">This goal is turned off, so it isn’t in the plan.</p>
      )}
      {eg && eg.fund >= 0 && eg.firstNeedYear !== null && <ExplainReserve prep={prep} goalIndex={eg.index} />}
      {eg && st && <FundingChart prep={prep} goalIndex={eg.index} stats={st} />}
      <KindSettings goal={goal} update={update} accounts={s.accounts} />
      {goal.flexible && <FlexibleDate goal={goal} />}
      <Funding goal={goal} scenario={s} />
      <GoalEditor goal={goal} accounts={s.accounts} update={update} />
    </div>
  )
}

function Outlook({
  prep,
  stats,
  required,
  goal,
}: {
  prep: Prepared
  stats: GoalStats | null
  required: number | null
  goal: GoalT
}) {
  const eg = prep.goals.find((g) => g.id === goal.id)!
  const detail = useGoalResults((x) => x.detail)
  // What's left in its fund after its last need (median, today's dollars) [D: OQ-BLD-6].
  let leftover: number | null = null
  if (detail && eg.fund >= 0 && eg.lastNeedYear !== null && prep.accounts[eg.fund]?.goalOnly) {
    const yi = eg.lastNeedYear - prep.baseYear
    const nAcc = prep.accounts.length
    if (yi >= 0 && yi < detail.years) {
      const vals: number[] = []
      for (let p = 0; p < detail.paths; p++) {
        const v = detail.byAccount[(p * detail.years + yi) * nAcc + eg.fund]!
        if (!Number.isNaN(v)) vals.push(v)
      }
      if (vals.length) leftover = percentiles(vals).p50
    }
  }
  const tiles = [
    {
      id: 'probability',
      label: savedFor(eg) ? 'Chance its fund pays it' : 'Chance it’s paid in full',
      text: stats ? `${Math.round(stats.probability * 100)}%` : '…',
    },
    {
      id: 'status',
      label: 'Status',
      text: stats ? STATUS_LABEL[stats.status] : '…',
      status: stats?.status,
    },
    ...(eg.fund >= 0
      ? [
          {
            id: 'funded',
            label: eg.firstNeedYear ? `Reserve at ${eg.firstNeedYear} (median, today’s $)` : 'Reserve',
            text: stats?.reserveAtDate ? money(stats.reserveAtDate.p50) : '…',
          },
          {
            id: 'required',
            label: 'To be on track (per year, today’s $)',
            text: required === null ? '—' : money(required),
          },
        ]
      : []),
    ...(eg.fund >= 0 && stats
      ? [
          {
            id: 'gap',
            label: 'Gap: not paid from its fund (mean, today’s $)',
            text: money(stats.need * (1 - stats.fromReserve)),
          },
        ]
      : []),
    ...(leftover !== null
      ? [{ id: 'leftover', label: `Left in the 529 after ${eg.lastNeedYear} (median)`, text: money(leftover) }]
      : []),
    {
      id: 'need',
      label: 'Total needed (today’s $)',
      text: money(eg.needs.reduce((t, x) => t + x, 0)),
    },
  ]
  return (
    <div className="grid gap-2">
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2" aria-label="Goal outlook">
        {tiles.map((t) => (
          <div key={t.id} className="rounded-md border p-2" data-testid={`goal-${t.id}`}>
            <dt className="text-[11px] text-muted-foreground">{t.label}</dt>
            <dd className="flex items-center gap-1 font-mono font-semibold text-sm tabular-nums">
              {'status' in t && t.status && (
                <span aria-hidden className={cn('inline-block size-2.5 rounded-sm', STATUS_CLASS[t.status])} />
              )}
              {t.text}
            </dd>
          </div>
        ))}
      </dl>
      {stats && stats.unpaid > 1 && (
        <p className="text-destructive text-xs" role="status">
          On average {money(stats.unpaid)} of it goes unpaid ({Math.round((1 - stats.paidProb) * 100)}% of outcomes fall
          short).
        </p>
      )}
    </div>
  )
}

/** The reserve's bands by year against the goal's needs (today's dollars, inflation at its mean). */
function FundingChart({ prep, goalIndex, stats }: { prep: Prepared; goalIndex: number; stats: GoalStats }) {
  const g = prep.goals[goalIndex]!
  const asm = prep.scenario.assumptions
  const spread = prep.scenario.healthcare.medicalInflationSpread
  const byYear = new Map(stats.reserve.map((p) => [p.year, p]))
  const first = prep.baseYear
  const last = Math.max((g.lastNeedYear ?? first) + 1, first + 5)
  const data = []
  for (let y = first; y <= last && y - first < g.needs.length; y++) {
    const yi = y - first
    const real =
      (g.needs[yi]! * expectedFactor(g.growth, yi, asm.inflation.mean, spread)) / (1 + asm.inflation.mean) ** yi
    const p = byYear.get(y)
    data.push({
      year: y,
      need: real > 0 ? real : undefined,
      outer: p ? [p.p10, p.p90] : undefined,
      inner: p ? [p.p25, p.p75] : undefined,
      p50: p?.p50,
    })
  }
  const hasReserve = stats.reserve.length > 0
  return (
    <ChartFrame
      title={hasReserve ? 'Reserve and needs (today’s $)' : 'Needs (today’s $)'}
      legend={[
        ...(hasReserve
          ? [
              { label: 'Reserve (median)', color: 'var(--band-line)' },
              { label: '25th–75th', color: 'var(--band-inner)', band: true },
              { label: '10th–90th', color: 'var(--band-outer)', band: true },
            ]
          : []),
        { label: 'Need', color: 'var(--chart-2)', band: true },
      ]}
      table={{
        columns: ['Year', 'Need', ...(hasReserve ? ['Reserve p10', 'Median', 'p90'] : [])],
        rows: data.map((d) => [
          d.year,
          d.need === undefined ? '' : fullMoney(d.need),
          ...(hasReserve
            ? [
                d.outer ? fullMoney(d.outer[0]!) : '',
                d.p50 === undefined ? '' : fullMoney(d.p50),
                d.outer ? fullMoney(d.outer[1]!) : '',
              ]
            : []),
        ]),
      }}
    >
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--grid-line)" />
          <XAxis dataKey="year" tick={AXIS} stroke="var(--grid-line)" />
          <YAxis tick={AXIS} tickFormatter={compactMoney} width={56} stroke="var(--grid-line)" />
          <Tooltip
            formatter={(v) =>
              Array.isArray(v) ? v.map((x) => fullMoney(Number(x))).join(' – ') : fullMoney(Number(v))
            }
            contentStyle={{ fontSize: 11 }}
          />
          {hasReserve && (
            <Area dataKey="outer" name="10th–90th" stroke="none" fill="var(--band-outer)" isAnimationActive={false} />
          )}
          {hasReserve && (
            <Area dataKey="inner" name="25th–75th" stroke="none" fill="var(--band-inner)" isAnimationActive={false} />
          )}
          <Bar dataKey="need" name="Need" fill="var(--chart-2)" isAnimationActive={false} />
          {hasReserve && (
            <Line
              dataKey="p50"
              name="Median reserve"
              stroke="var(--band-line)"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

/** The accounts that fund the goal, linked to their registers [FR-UI-24], and this year's saving for it [P15.8]. */
function Funding({ goal, scenario }: { goal: GoalT; scenario: PlanScenarioT }) {
  // Balances as the plan starts with them: the ledger's for a linked account, unless overridden [P15.2].
  const rows = usePlanAccountRows()
  const planned = rows?.map((r) => r.account) ?? scenario.accounts
  const accounts = goal.funding.map((ref) =>
    planned.find((a) => a.id === ref || a.label === ref || (!a.id && !a.label && a.ledgerAcctId === ref)),
  )
  const ledgerName = (id: string) => rows?.find((r) => r.ledger?.acctId === id)?.ledger?.name
  return (
    <Panel
      title="Funded from"
      description={
        goal.funding.length === 0
          ? 'No account saves for this goal: it’s paid from the year’s money when it falls due (in retirement, through withdrawals).'
          : 'The balance at the start of the plan is the goal’s starting point.'
      }
    >
      {goal.funding.length > 0 && (
        <ul className="grid gap-1 text-xs" aria-label="Funding accounts">
          {accounts.map((a, i) => (
            <li key={goal.funding[i]}>
              {a?.ledgerAcctId ? (
                <Link
                  to="/past/register/$acctId"
                  params={{ acctId: a.ledgerAcctId }}
                  className="text-brand underline underline-offset-2"
                >
                  {a.label ?? ledgerName(a.ledgerAcctId) ?? goal.funding[i]}
                </Link>
              ) : (
                <span>{a?.label ?? goal.funding[i]}</span>
              )}
              {a?.balance !== undefined && <span className="text-muted-foreground"> · {money(a.balance)} now</span>}
              {!a && <span className="text-destructive"> · no such account in this scenario</span>}
            </li>
          ))}
        </ul>
      )}
      <GoalProgress goal={goal} />
    </Panel>
  )
}

/**
 * The goal in the ledger [P15.8, FR-BUD-24, FR-BUD-20]: the budget's lines that save for it, its earmark's balance,
 * and this year's actual saving next to the plan's.
 */
function GoalProgress({ goal }: { goal: GoalT }) {
  const g = useGoalLedgerViews()
  const v = g?.views.get(goal.id)
  if (!g || !v) return null
  const names = new Map(g.facts.accounts.map((a) => [a.id as string, a.name ?? (a.id as string)]))
  const c = goal.contribution
  const plan =
    c.plan === 'budget'
      ? `${formatCents(v.budgetYearly ?? 0)} a year, from the budget`
      : c.plan === 'fixed'
        ? `${money((c.amount ?? 0) * (c.period === 'month' ? 12 : 1))} a year`
        : c.plan === 'percent'
          ? `${Math.round((c.percent ?? 0) * 1000) / 10}% of pay`
          : c.plan === 'required'
            ? 'what it takes'
            : 'nothing'
  return (
    <div className="grid gap-1 text-xs" data-testid="goal-progress">
      {v.lines.length > 0 ? (
        <p>
          The {v.budgetYear} budget saves for it:{' '}
          {v.lines
            .map(
              (l) =>
                `${l.description || names.get(l.acctId)} ${formatCents(l.cents)}${l.earmark ? ' (earmark)' : ''}${
                  l.sharedBy > 1 ? `, shared by ${l.sharedBy} goals` : ''
                }`,
            )
            .join('; ')}
          .
        </p>
      ) : (
        <p className="text-muted-foreground">
          No line in the {v.budgetYear ?? 'next year’s'} budget pays into its accounts.{' '}
          <Link to="/next-year" className="text-brand underline underline-offset-2">
            Budget lines
          </Link>{' '}
          that pay into a funding account save for the goal.
        </p>
      )}
      {v.earmark && (
        <p>
          Earmark on {names.get(v.earmark.acctId) ?? v.earmark.acctId}:{' '}
          {v.earmark.balance === null ? 'its balance isn’t known yet' : `${formatCents(v.earmark.balance)} set aside`}
          {g.facts.asOf ? `, as of ${g.facts.asOf}` : ''}.
        </p>
      )}
      {v.savedThisYear !== null && v.thisYear && (
        <p>
          <span className="font-medium">This year:</span>{' '}
          <span data-testid="saved-this-year">{formatCents(v.savedThisYear)}</span> saved from {v.thisYear.from} to{' '}
          {v.thisYear.to} (its accounts’ balance change{v.earmark ? ' and the earmark’s set-aside' : ''}). The plan
          saves {plan}.
        </p>
      )}
    </div>
  )
}

function GoalEditor({
  goal,
  accounts,
  update,
}: {
  goal: GoalT
  accounts: PlanScenarioT['accounts']
  update: (recipe: (g: GoalT) => void, label?: string) => void
}) {
  const c = goal.contribution
  const rows = usePlanAccountRows()
  const ledger = useGoalLedgerViews()
  const view = ledger?.views.get(goal.id)
  // Funding: the scenario's stored accounts by id or label, and the ledger's other accounts by their id (P15.8).
  const fundingOptions = [
    ...accounts.flatMap((a) => {
      const ref = a.id ?? a.label
      if (!ref) return []
      const name =
        a.label ?? (a.ledgerAcctId ? rows?.find((r) => r.ledger?.acctId === a.ledgerAcctId)?.ledger?.name : undefined)
      return [{ value: ref, label: name && name !== ref ? name : ref }]
    }),
    ...(rows ?? []).flatMap((r) =>
      r.storedIndex === null && r.ledger ? [{ value: r.ledger.acctId, label: r.ledger.name }] : [],
    ),
  ]
  // Earmarks: expense accounts with an earmarked line in the year-1 budget or this year's.
  const facts = ledger?.facts
  const earmarkIds = new Set<string>([
    ...(facts?.budget?.year1.lines ?? []).flatMap((l) => (l.earmark && l.acctId ? [l.acctId] : [])),
    ...(facts?.earmarks?.keys() ?? []),
    ...(goal.earmark ? [goal.earmark] : []),
  ])
  const nameOf = (id: string) => facts?.accounts.find((a) => a.id === id)?.name ?? id
  const firstCash = () => {
    const stored = accounts.find((a) => a.type === 'cash' && (a.id ?? a.label))
    if (stored) return (stored.id ?? stored.label)!
    return rows?.find((r) => r.account.type === 'cash' && r.ledger)?.ledger?.acctId
  }
  const fromBudget = c.plan === 'budget' || (c.plan === 'fixed' && (view?.lines.length ?? 0) > 0)
  return (
    <Panel title="Settings" description="Changes apply to this scenario right away.">
      <FieldRow>
        <Field
          label="Name"
          tip="A name for the goal, shown on the timeline."
          type="text"
          value={goal.name}
          onCommit={(v) =>
            update((g) => {
              g.name = String(v)
            })
          }
        />
        <SelectField
          label="Kind"
          tip="What the goal is for."
          value={goal.kind}
          options={kindOptions}
          onChange={(v) =>
            update((g) => {
              g.kind = v
            })
          }
        />
        <Field
          label={goal.house ? 'Price' : goal.end && !goal.every ? 'Amount per year' : 'Amount'}
          tip="What it costs each time it falls due (each year, for a yearly goal)."
          type="currency"
          value={goal.amount}
          min={0}
          onCommit={(v) =>
            update((g) => {
              g.amount = Number(v)
            })
          }
        />
        <SelectField
          label="Dollars"
          tip="Today’s dollars grow with the goal’s index until it falls due; nominal amounts are used as entered."
          value={goal.dollars}
          options={[
            { value: 'today', label: 'Today’s dollars' },
            { value: 'nominal', label: 'Nominal' },
          ]}
          onChange={(v) =>
            update((g) => {
              g.dollars = v
            })
          }
        />
        <Field
          label="Date"
          tip="The month it falls due (the first time, for a repeating or yearly goal)."
          type="yearMonth"
          value={goal.date}
          optional
          onCommit={(v) =>
            update((g) => {
              if (v) g.date = String(v)
              else delete g.date
            })
          }
        />
        <Field
          label="Until"
          tip="For a yearly goal, the last month; for a repeating one, the last month a repeat can fall in. Empty: it repeats for life."
          type="yearMonth"
          value={goal.end}
          optional
          onCommit={(v) =>
            update((g) => {
              if (v) g.end = String(v)
              else delete g.end
            })
          }
        />
        <Field
          label="Earliest (flexible)"
          tip="A flexible goal’s earliest date; with a latest date, the page finds the earliest date it’s affordable."
          type="yearMonth"
          value={goal.flexible?.earliest}
          optional
          onCommit={(v) =>
            update((g) => {
              if (v) g.flexible = { earliest: String(v), latest: g.flexible?.latest ?? String(v) }
              else delete g.flexible
            })
          }
        />
        <Field
          label="Latest (flexible)"
          tip="A flexible goal’s latest date: the search for an affordable date stops here."
          type="yearMonth"
          value={goal.flexible?.latest}
          optional
          onCommit={(v) =>
            update((g) => {
              if (v) g.flexible = { earliest: g.flexible?.earliest ?? String(v), latest: String(v) }
              else delete g.flexible
            })
          }
        />
        <Field
          label="Every (years)"
          tip="Repeat every this many years, for example a car every 8 years, for life unless it has an end. Leave empty for once or yearly."
          type="integer"
          value={goal.every}
          optional
          min={1}
          max={50}
          onCommit={(v) =>
            update((g) => {
              if (v) g.every = Number(v)
              else delete g.every
            })
          }
        />
        <SelectField
          label="Grows with"
          tip="How the cost grows until it falls due: inflation, college costs, home prices, medical costs, or not at all."
          value={typeof goal.index === 'number' ? 'inflation' : goal.index}
          options={indexOptions}
          onChange={(v) =>
            update((g) => {
              g.index = v
            })
          }
        />
        <Field
          label="Priority"
          tip="1 is funded first. Within a priority, must-haves come before nice-to-haves, then earlier dates."
          type="integer"
          value={goal.priority}
          min={1}
          max={10}
          onCommit={(v) =>
            update((g) => {
              g.priority = Number(v)
            })
          }
        />
        <SelectField
          label="Importance"
          tip="A must-have that can’t be paid fails the plan; nice-to-haves are reported on their own."
          value={goal.importance}
          options={[
            { value: 'must', label: 'Must-have' },
            { value: 'nice', label: 'Nice-to-have' },
          ]}
          onChange={(v) =>
            update((g) => {
              g.importance = v
            })
          }
        />
        <SelectField
          label="Funded from"
          tip="The account that saves for the goal; its balance now is the starting point."
          value={goal.funding[0] ?? ''}
          options={[{ value: '', label: 'None (pay when due)' }, ...fundingOptions]}
          onChange={(v) =>
            update((g) => {
              g.funding = v ? [v] : []
            })
          }
        />
        <SelectField
          label="Earmark"
          tip="A budget line's earmark (sinking fund) that saves for this goal: its balance is the starting point and its line is the goal's saving, not spending."
          value={goal.earmark ?? ''}
          options={[{ value: '', label: 'None' }, ...[...earmarkIds].map((id) => ({ value: id, label: nameOf(id) }))]}
          onChange={(v) =>
            update((g) => {
              if (!v) {
                delete g.earmark
                return
              }
              g.earmark = v
              // The earmark's money sits in a cash account: the goal's funding account, if it has none.
              const cash = g.funding.length === 0 ? firstCash() : undefined
              if (cash) g.funding = [cash]
            }, 'link the goal to an earmark')
          }
        />
        <SelectField
          label="Saving while working"
          tip="How much to set aside each working year: what it takes to be on track, a fixed amount, a share of pay, or nothing."
          value={c.plan}
          options={[
            { value: 'required', label: 'What it takes' },
            { value: 'budget', label: 'From the budget' },
            { value: 'fixed', label: 'Fixed amount' },
            { value: 'percent', label: 'Share of pay' },
            { value: 'none', label: 'None' },
          ]}
          onChange={(v) =>
            update((g) => {
              g.contribution.plan = v
            })
          }
        />
        {fromBudget && (
          <LedgerValue
            label="Per year"
            tip="What the year-1 budget's lines into the funding account (and its earmark) set aside each year, in today's dollars."
            type="currency"
            ledgerValue={view?.budgetYearly != null ? view.budgetYearly / 100 : undefined}
            source={
              <Link to="/next-year" className="text-brand underline underline-offset-2">
                the {view?.budgetYear ?? 'next year’s'} budget
              </Link>
            }
            override={c.plan === 'fixed' ? (c.amount ?? 0) * (c.period === 'month' ? 12 : 1) : undefined}
            onOverride={(v) =>
              update((g) => {
                if (v === undefined) {
                  g.contribution = { plan: 'budget', period: g.contribution.period }
                } else {
                  g.contribution = { plan: 'fixed', amount: v, period: 'year' }
                }
              })
            }
            min={0}
          />
        )}
        {c.plan === 'fixed' && !fromBudget && (
          <Field
            label={c.period === 'month' ? 'Per month' : 'Per year'}
            tip="The amount set aside, in today’s dollars, while anyone works."
            type="currency"
            value={c.amount ?? 0}
            min={0}
            onCommit={(v) =>
              update((g) => {
                g.contribution.amount = Number(v)
              })
            }
          />
        )}
        {c.plan === 'percent' && (
          <Field
            label="Share of pay"
            tip="The share of the household’s pay set aside while anyone works."
            type="percent"
            value={c.percent ?? 0}
            min={0}
            max={1}
            onCommit={(v) =>
              update((g) => {
                g.contribution.percent = Number(v)
              })
            }
          />
        )}
        <SelectField
          label="Deductible"
          tip="A charitable gift or medical cost counts as an itemized deduction in the year it’s paid."
          value={goal.deductible ?? ''}
          options={[
            { value: '', label: 'No' },
            { value: 'charity', label: 'Charity' },
            { value: 'medical', label: 'Medical' },
          ]}
          onChange={(v) =>
            update((g) => {
              if (v) g.deductible = v
              else delete g.deductible
            })
          }
        />
        <SwitchField
          label="In the plan"
          tip="Off leaves the goal here but out of the plan, to compare with and without it."
          checked={goal.included}
          onChange={(v) =>
            update((g) => {
              g.included = v
            })
          }
        />
      </FieldRow>
    </Panel>
  )
}

/**
 * A flexible goal's earliest affordable date [FR-GOAL-11, D: OQ-BLD-22]: searched on the mean path, confirmed by Monte
 * Carlo, with the goal and every must-have at the scenario's goal target. The plan uses the goal's date when it has
 * one (and its earliest date otherwise); "Use this date" sets it.
 */
function FlexibleDate({ goal }: { goal: GoalT }) {
  const file = useEffectiveFile()
  const scenarioId = useDocument((s) => s.activeScenarioId)
  const [result, setResult] = useState<FlexResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  useEffect(() => {
    if (!file || !scenarioId || !goal.flexible) return
    const ac = new AbortController()
    const scenario = file.scenarios.find((x) => x.id === scenarioId)
    const timer = setTimeout(async () => {
      setRunning(true)
      setError(null)
      try {
        const r = await getPool().run(
          'earliestDate',
          {
            file,
            scenarioId,
            goalId: goal.id,
            paths: Math.min(300, scenario?.simulation.paths ?? 300),
            seed: scenario?.simulation.seed ?? 1,
          },
          { signal: ac.signal },
        )
        setResult(r)
        setRunning(false)
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) {
          setError(e instanceof Error ? e.message : String(e))
          setRunning(false)
        }
      }
    }, 500)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
  }, [file, scenarioId, goal.id, goal.flexible])
  const target = file?.scenarios.find((x) => x.id === scenarioId)?.goalSettings.targetProbability ?? 0.8
  return (
    <Panel
      title="Earliest affordable date"
      description={`The first date from ${goal.flexible!.earliest} to ${goal.flexible!.latest}, a year apart, when this goal and every must-have are funded in at least ${Math.round(target * 100)}% of outcomes.`}
    >
      <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="earliest-date" aria-live="polite">
        {running && !result && <span className="text-muted-foreground">Searching…</span>}
        {error && <span className="text-destructive">{error}</span>}
        {result &&
          (result.earliest ? (
            <>
              <span className="font-mono font-semibold">{result.earliest}</span>
              <span className="text-muted-foreground text-xs">
                funded in {Math.round((result.probability ?? 0) * 100)}% of outcomes
              </span>
              {goal.date !== result.earliest && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    updateScenario((sc) => {
                      const g = sc.goals.find((x) => x.id === goal.id)
                      if (g) g.date = result.earliest!
                    }, 'use earliest date')
                  }
                >
                  Use this date
                </Button>
              )}
            </>
          ) : (
            <span>No date in the range is affordable at that level.</span>
          ))}
        {running && result && <span className="text-muted-foreground text-xs">Updating…</span>}
      </div>
      {result && (
        <table className={TABLE.compact} aria-label="Dates checked">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={thClass('compact')}>Date</th>
              <th className={thClass('compact')}>Mean path</th>
              <th className={thClass('compact', true)}>Chance (lowest)</th>
            </tr>
          </thead>
          <tbody>
            {result.candidates.map((c) => (
              <tr key={c.date} className={ROW.compact}>
                <td className={tdClass('compact')}>{c.date}</td>
                <td className={tdClass('compact')}>{c.deterministic ? 'Funded' : 'Short'}</td>
                <td className={tdClass('compact', true)}>
                  {c.probability === undefined ? '—' : `${Math.round(c.probability * 100)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

/** Settings that belong to the goal's kind [FR-GOAL-2, FR-GOAL-3, FR-GOAL-12]. */
function KindSettings({
  goal,
  update,
  accounts,
}: {
  goal: GoalT
  update: (recipe: (g: GoalT) => void, label?: string) => void
  accounts: PlanScenarioT['accounts']
}) {
  const file = useFile()
  // Debts and the mortgage as the plan runs them, from loan accounts [P15.3].
  const engineFile = useEffectiveFile()
  const debtRows = usePlanDebtRows()
  const children = file?.household.dependents.map((d) => d.name) ?? []
  const childField = (
    <SelectField
      label="Child"
      tip="The dependent this goal is for; their birth date sets when school starts."
      value={goal.child ?? ''}
      options={[{ value: '', label: '—' }, ...children.map((c) => ({ value: c, label: c }))]}
      onChange={(v) =>
        update((g) => {
          if (v) g.child = v
          else delete g.child
        })
      }
    />
  )
  if (goal.kind === 'emergency-fund') {
    const e = goal.emergency ?? { basis: 'months' as const, months: 6 }
    return (
      <Panel
        title="Emergency fund"
        description="The target is months of essential spending (needs, housing and healthcare) or a fixed amount, kept in a cash account and refilled by the waterfall’s emergency-fund steps."
      >
        <FieldRow>
          <SelectField
            label="Target"
            tip="Months of essential spending, or the goal’s amount."
            value={e.basis}
            options={[
              { value: 'months', label: 'Months of essentials' },
              { value: 'fixed', label: 'Fixed amount' },
            ]}
            onChange={(v) =>
              update((g) => {
                g.emergency = { ...e, basis: v }
              })
            }
          />
          <Field
            label="Months"
            tip="How many months of essential spending to keep (6 by default)."
            type="number"
            value={e.months}
            min={0}
            max={24}
            onCommit={(v) =>
              update((g) => {
                g.emergency = { ...e, months: Number(v) }
              })
            }
          />
        </FieldRow>
        {!accounts.some((a) => a.type === 'cash') && (
          <p className="text-destructive text-xs">The emergency fund needs a cash account.</p>
        )}
      </Panel>
    )
  }
  if (goal.kind === 'college') {
    const c = goal.college ?? { preset: 'public-in-state' as const, years: 4, share: 1, aid: 0 }
    const set = (patch: Partial<typeof c>) =>
      update((g) => {
        g.college = { ...c, ...patch }
      })
    return (
      <Panel
        title="College"
        description="A yearly cost from the August the child turns 18 (unless the goal has a date), from published averages or your own figure."
      >
        <FieldRow>
          {childField}
          <SelectField
            label="Cost basis"
            tip="Published average cost of attendance (College Board), or the goal’s amount as your own yearly cost."
            value={c.preset}
            options={[
              { value: 'public-in-state', label: 'Public, in-state' },
              { value: 'public-out-of-state', label: 'Public, out-of-state' },
              { value: 'private', label: 'Private nonprofit' },
              { value: 'custom', label: 'Custom (the amount)' },
            ]}
            onChange={(v) => set({ preset: v })}
          />
          <Field
            label="Years"
            tip="Years of school to pay for."
            type="integer"
            value={c.years}
            min={1}
            max={10}
            onCommit={(v) => set({ years: Number(v) })}
          />
          <Field
            label="Parents’ share"
            tip="The share of the cost you intend to pay."
            type="percent"
            value={c.share}
            min={0}
            max={1}
            onCommit={(v) => set({ share: Number(v) })}
          />
          <Field
            label="Aid per year"
            tip="Expected scholarships and aid each year, in today’s dollars, taken off the cost."
            type="currency"
            value={c.aid}
            min={0}
            onCommit={(v) => set({ aid: Number(v) })}
          />
          <Field
            label="College cost spread"
            tip="How much faster than inflation college costs grow (2% by default)."
            type="percent"
            value={goal.indexSpread ?? 0.02}
            min={-0.05}
            max={0.1}
            onCommit={(v) =>
              update((g) => {
                g.indexSpread = Number(v)
              })
            }
          />
        </FieldRow>
        <p className="text-muted-foreground text-xs">
          Fund it from a 529 plan: it grows tax-free, and SC deducts contributions in full. Money left over stays in the
          529.
        </p>
      </Panel>
    )
  }
  if (goal.kind === 'financial-independence') return <IndependencePanel goal={goal} />
  if (goal.education) {
    const e = goal.education
    const set = (patch: Partial<typeof e>) =>
      update((g) => {
        g.education = { ...e, ...patch }
      })
    return (
      <Panel
        title="Adult education"
        description="The goal’s amount each year from its date to its “Until” date. Pay can fall meanwhile and rise afterwards; a 529 with the adult as beneficiary can fund it."
      >
        <FieldRow>
          <SelectField
            label="Who"
            tip="The adult in school."
            value={e.person}
            options={[
              { value: 'person1', label: file ? personName(file, 'person1') : 'Person 1' },
              { value: 'person2', label: file ? personName(file, 'person2') : 'Person 2' },
            ]}
            onChange={(x) => set({ person: x })}
          />
          <Field
            label="Pay cut during"
            tip="How much of the pay stops while in school (100% for none)."
            type="percent"
            value={e.cut}
            min={0}
            max={1}
            onCommit={(x) => set({ cut: Number(x) })}
          />
          <Field
            label="Raise after"
            tip="How much pay rises after finishing."
            type="percent"
            value={e.raiseAfter}
            min={0}
            max={2}
            onCommit={(x) => set({ raiseAfter: Number(x) })}
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.childAccount) {
    const c = goal.childAccount
    const set = (patch: Partial<typeof c>) =>
      update((g) => {
        g.childAccount = { ...c, ...patch }
      })
    return (
      <Panel
        title="Child’s own account"
        description="Owned by the child: counted in the household’s net worth, but not in the money for your goals and retirement. The goal’s amount is added each year from its date to its “Until” date. Kiddie tax and financial aid effects aren’t modeled."
      >
        <FieldRow>
          {childField}
          <SelectField
            label="Kind"
            tip="A custodial (UTMA/UGMA) account, or a Roth IRA for a child with earned income."
            value={c.type}
            options={[
              { value: 'custodial', label: 'Custodial (UTMA/UGMA)' },
              { value: 'roth', label: 'Child’s Roth IRA' },
            ]}
            onChange={(x) => set({ type: x })}
          />
          <Field
            label="Balance now"
            tip="The account’s balance at the start of the plan."
            type="currency"
            value={c.balance}
            min={0}
            onCommit={(x) => set({ balance: Number(x) })}
          />
          <Field
            label="Expected return"
            tip="The account’s expected yearly return."
            type="percent"
            value={c.return}
            min={-0.5}
            max={0.5}
            onCommit={(x) => set({ return: Number(x) })}
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.kind === 'trip' && !goal.careerBreak) {
    return (
      <Panel title="Trip or sabbatical" description="Once, or every few years (set “Every” in Settings).">
        <FieldRow>
          <SwitchField
            label="Sabbatical (time off work)"
            tip="Pair the trip with a career break: pay stops from the goal’s date to its “Until” date."
            checked={false}
            onChange={(v) =>
              update((g) => {
                if (v) g.careerBreak = { person: 'person1', cut: 1 }
              })
            }
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.pledge) {
    const pl = goal.pledge
    const set = (patch: Partial<typeof pl>) =>
      update((g) => {
        g.pledge = { ...pl, ...patch }
      })
    return (
      <Panel
        title="Giving pledge"
        description="A yearly gift for a number of years from the goal’s date, or a total spread over them. Pledges are saved for right after the employer match."
      >
        <FieldRow>
          <Field
            label="Recipient"
            tip="Who the pledge is to, for example a church building campaign."
            type="text"
            value={pl.recipient}
            optional
            onCommit={(x) => set({ recipient: x ? String(x) : undefined })}
          />
          <Field
            label="Total pledged"
            tip="The total, spread evenly over the years; leave empty to give the goal’s amount each year."
            type="currency"
            value={pl.total}
            optional
            min={0}
            onCommit={(x) => set({ total: x === undefined ? undefined : Number(x) })}
          />
          <Field
            label="Years"
            tip="How many years the pledge runs."
            type="integer"
            value={pl.years}
            min={1}
            max={50}
            onCommit={(x) => set({ years: Number(x) })}
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.legacy) {
    return (
      <Panel
        title="Legacy"
        description="Leave the goal’s amount, in today’s dollars and after the heirs’ tax, at the end of the plan. As a soft target it’s reported as the chance of meeting it; as a hard floor, outcomes that end below it count as failures."
      >
        <FieldRow>
          <SwitchField
            label="Hard floor"
            tip="Count outcomes that leave less than the amount as failures of the plan."
            checked={goal.legacy.hardFloor}
            onChange={(v) =>
              update((g) => {
                g.legacy = { hardFloor: v }
              })
            }
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.windfall) {
    return (
      <Panel
        title="Windfall giving"
        description="A share of each windfall (bonuses, inheritances, gains on selling a home) is given in the year it comes."
      >
        <FieldRow>
          <Field
            label="Share given"
            tip="The share of each windfall set aside for giving."
            type="percent"
            value={goal.windfall.share}
            min={0}
            max={1}
            onCommit={(x) =>
              update((g) => {
                g.windfall = { share: Number(x) }
              })
            }
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.bunching) return <BunchingPanel goal={goal} update={update} />
  if (goal.travel) {
    const t = goal.travel
    return (
      <Panel
        title="Retirement travel"
        description="The goal’s amount each year from its date (the hand-off to retirement when it has none) through its end age, stepping down to a share from an age."
      >
        <FieldRow>
          <Field
            label="Ends at age"
            tip="The age the travel spending ends (Person 1’s age unless the goal is dated by Person 2’s)."
            type="number"
            value={goal.endAge}
            optional
            min={0}
            max={120}
            onCommit={(x) =>
              update((g) => {
                if (x === undefined) delete g.endAge
                else g.endAge = Number(x)
              })
            }
          />
          <Field
            label="Steps down at age"
            tip="From this age the yearly amount falls to the share below."
            type="number"
            value={t.stepDownAge}
            optional
            min={0}
            max={120}
            onCommit={(x) =>
              update((g) => {
                g.travel = { ...t, stepDownAge: x === undefined ? undefined : Number(x) }
              })
            }
          />
          <Field
            label="Steps down to"
            tip="The share of the yearly amount after the step-down."
            type="percent"
            value={t.stepDownTo}
            min={0}
            max={1}
            onCommit={(x) =>
              update((g) => {
                g.travel = { ...t, stepDownTo: Number(x) }
              })
            }
          />
        </FieldRow>
        <p className="text-muted-foreground text-xs">
          Setup › Assumptions also offers a real decline in spending per year of retirement.
        </p>
      </Panel>
    )
  }
  if (goal.phased) {
    const ph = goal.phased
    return (
      <Panel
        title="Phased retirement"
        description="One adult works part time from the goal’s date to its “Until” date, before retiring fully. Saving from pay continues at the same rates, on the lower pay."
      >
        <FieldRow>
          <SelectField
            label="Who"
            tip="The adult who works part time."
            value={ph.person}
            options={[
              { value: 'person1', label: file ? personName(file, 'person1') : 'Person 1' },
              { value: 'person2', label: file ? personName(file, 'person2') : 'Person 2' },
            ]}
            onChange={(x) =>
              update((g) => {
                g.phased = { ...ph, person: x }
              })
            }
          />
          <Field
            label="Share of pay"
            tip="The part-time pay as a share of full pay."
            type="percent"
            value={ph.share}
            min={0}
            max={1}
            onCommit={(x) =>
              update((g) => {
                g.phased = { ...ph, share: Number(x) }
              })
            }
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.reserveTarget) {
    return (
      <Panel
        title="Reserve"
        description="The goal’s amount, in today’s dollars, set aside in its funding account by its date and then held: it’s spent only if you plan a care cost as an expense."
      >
        {goal.funding.length === 0 && (
          <p className="text-destructive text-xs">Choose a funding account in Settings to hold the reserve.</p>
        )}
      </Panel>
    )
  }
  if (goal.downsize?.useSalePlan) {
    return (
      <Panel
        title="Selling the home"
        description="This goal presents the home’s sale plan as it is: change the sale date or the next home’s cost in Setup › Home."
      >
        <DownsizeReport goal={goal} />
      </Panel>
    )
  }
  if (goal.downsize) {
    const d = goal.downsize
    const set = (patch: Partial<typeof d>) =>
      update((g) => {
        g.downsize = { ...d, ...patch }
      })
    return (
      <Panel
        title="Downsizing or relocating"
        description="Sell the home at the goal’s date: buy a smaller one (its cost, with carrying costs cut by a share), or move to rent. A move to another state changes residence the next January."
      >
        <FieldRow>
          <Field
            label="Next home’s cost"
            tip="What the smaller home costs, in today’s dollars (0 to rent instead)."
            type="currency"
            value={d.replacementCost}
            min={0}
            onCommit={(x) => set({ replacementCost: Number(x) })}
          />
          <Field
            label="Carrying costs cut"
            tip="How much lower the next home’s property tax, insurance and maintenance are."
            type="percent"
            value={d.carryingCut}
            min={0}
            max={1}
            onCommit={(x) => set({ carryingCut: Number(x) })}
          />
          <Field
            label="Rent per year"
            tip="Rent after moving, in today’s dollars (for a move to rent or a retirement community)."
            type="currency"
            value={d.rentAfter}
            min={0}
            onCommit={(x) => set({ rentAfter: Number(x) })}
          />
          <Field
            label="Moving to (state)"
            tip="A two-letter state code for a move to another state; leave empty to stay."
            type="text"
            value={d.state}
            optional
            onCommit={(x) => set({ state: x ? String(x).toUpperCase() : undefined })}
          />
        </FieldRow>
        <DownsizeReport goal={goal} />
      </Panel>
    )
  }
  if (goal.homeProject) {
    const h = goal.homeProject
    const set = (patch: Partial<typeof h>) =>
      update((g) => {
        g.homeProject = { ...h, ...patch }
      })
    return (
      <Panel
        title={goal.kind === 'aging-in-place' ? 'Aging in place' : 'Home project'}
        description="Paid from savings (in retirement, through withdrawals), optionally partly with a home equity loan that joins the debts. A share of the cost can be added to the home’s value."
      >
        <FieldRow>
          <Field
            label="Home equity loan share"
            tip="The share of the cost borrowed against the home (0 pays it all from savings)."
            type="percent"
            value={h.loanShare}
            min={0}
            max={1}
            onCommit={(x) => set({ loanShare: Number(x) })}
          />
          <Field
            label="Loan rate"
            tip="The home equity loan’s annual interest rate."
            type="percent"
            value={h.rate}
            min={0}
            max={0.3}
            onCommit={(x) => set({ rate: Number(x) })}
          />
          <Field
            label="Loan term (months)"
            tip="How many monthly payments the loan takes."
            type="integer"
            value={h.termMonths}
            min={1}
            max={360}
            onCommit={(x) => set({ termMonths: Number(x) })}
          />
          <Field
            label="Added to home value"
            tip="The share of the cost the home’s value rises by (0 by default: most projects don’t pay for themselves)."
            type="percent"
            value={h.valueIncrease}
            min={0}
            max={1}
            onCommit={(x) => set({ valueIncrease: Number(x) })}
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.repairs) {
    const sc = file?.scenarios.find((x) => x.goals.some((g) => g.id === goal.id))
    const due = sc
      ? goal.repairs
          .flatMap((c) => [1, 2, 3].map((k) => ({ year: c.lastReplaced + k * c.life, name: c.name })))
          .sort((x, y) => x.year - y.year)
          .map((d) => `${d.name} ${d.year}`)
      : []
    return (
      <Panel
        title="Repair reserve"
        description="Each component falls due every life after it was last replaced, while the home is owned (until a planned sale or the goal’s end). Saving “what it takes” funds it steadily: each component’s cost over its life, each working year."
      >
        <DataGrid
          label="Components"
          rows={goal.repairs}
          columns={repairColumns}
          newRow={() => ({ name: 'Component', cost: 5_000, life: 15, lastReplaced: new Date().getFullYear() })}
          onChange={(rows) =>
            update((g) => {
              g.repairs = rows
            })
          }
        />
        <p className="text-xs" data-testid="repair-funding">
          Steady funding: {money(repairFunding(goal))} a year (today’s dollars). Next due: {due.slice(0, 6).join(', ')}
          {due.length > 6 ? '…' : ''}
        </p>
      </Panel>
    )
  }
  if (goal.vehicle) {
    const v = goal.vehicle
    const set = (patch: Partial<typeof v>) =>
      update((g) => {
        g.vehicle = { ...v, ...patch }
      })
    return (
      <Panel
        title="Vehicle"
        description="Each purchase may be partly paid with a loan, which then joins the debts; the goal saves for the rest."
      >
        <FieldRow>
          <Field
            label="Loan share"
            tip="The share of each purchase paid with a loan (0 pays it all from savings)."
            type="percent"
            value={v.loanShare}
            min={0}
            max={1}
            onCommit={(x) => set({ loanShare: Number(x) })}
          />
          <Field
            label="Loan rate"
            tip="The loan’s annual interest rate."
            type="percent"
            value={v.rate}
            min={0}
            max={0.3}
            onCommit={(x) => set({ rate: Number(x) })}
          />
          <Field
            label="Loan term (months)"
            tip="How many monthly payments the loan takes."
            type="integer"
            value={v.termMonths}
            min={1}
            max={120}
            onCommit={(x) => set({ termMonths: Number(x) })}
          />
          <Field
            label="Property tax per year"
            tip="The vehicle’s personal property tax, in today’s dollars, paid in states that levy it."
            type="currency"
            value={v.propertyTax}
            min={0}
            onCommit={(x) => set({ propertyTax: Number(x) })}
          />
        </FieldRow>
      </Panel>
    )
  }
  if (goal.newChild) {
    const c = goal.newChild
    const set = (patch: Partial<typeof c>) =>
      update((g) => {
        g.newChild = { ...c, ...patch }
      })
    const money = (label: string, tip: string, key: 'infant' | 'preschool' | 'afterSchool' | 'other') => (
      <Field
        label={label}
        tip={tip}
        type="currency"
        value={c[key]}
        min={0}
        onCommit={(x) => set({ [key]: Number(x) })}
      />
    )
    return (
      <Panel
        title="New child"
        description="The goal’s amount is the birth or adoption cost at its date. The child joins the household as a dependent then (the child tax credit applies from that year), with childcare and other yearly costs in today’s dollars."
      >
        <FieldRow>
          <Field
            label="Child’s name"
            tip="The new dependent’s name."
            type="text"
            value={c.name}
            onCommit={(x) => set({ name: String(x) })}
          />
          {money('Infant care (0–2)', 'Childcare per year until age 3.', 'infant')}
          {money('Preschool (3–5)', 'Childcare per year from 3 to 5.', 'preschool')}
          {money('After school (6+)', 'Childcare per year from 6 until the end age.', 'afterSchool')}
          <Field
            label="Childcare ends at"
            tip="The age childcare stops."
            type="integer"
            value={c.childcareEndAge}
            min={1}
            max={18}
            onCommit={(x) => set({ childcareEndAge: Number(x) })}
          />
          {money('Other costs per year', 'Other costs of the child each year until 18.', 'other')}
        </FieldRow>
      </Panel>
    )
  }
  if (goal.careerBreak) {
    const b = goal.careerBreak
    const set = (patch: Partial<typeof b>) =>
      update((g) => {
        g.careerBreak = { ...b, ...patch }
      })
    return (
      <Panel
        title="Career break"
        description="One adult’s pay falls (or stops) from the goal’s date through its “Until” date; the goal’s amount is any extra cost per year meanwhile. Social Security’s earnings record reflects the gap."
      >
        <FieldRow>
          <SelectField
            label="Who"
            tip="The adult whose pay changes."
            value={b.person}
            options={[
              { value: 'person1', label: file ? personName(file, 'person1') : 'Person 1' },
              { value: 'person2', label: file ? personName(file, 'person2') : 'Person 2' },
            ]}
            onChange={(x) => set({ person: x })}
          />
          <Field
            label="Pay cut"
            tip="How much of the pay stops: 100% for no pay, 50% for half time."
            type="percent"
            value={b.cut}
            min={0}
            max={1}
            onCommit={(x) => set({ cut: Number(x) })}
          />
        </FieldRow>
        <BreakReport goal={goal} />
      </Panel>
    )
  }
  if (goal.kind === 'adult-children') {
    const gifts = goal.gifts ?? []
    const married = file?.household.people.person2 !== undefined
    const flags = giftFlags(goal, married, Number(file?.household.baseDate.slice(0, 4) ?? 2027), 0.025)
    return (
      <Panel
        title="Gifts"
        description="One-time gifts by date and child, in today’s dollars. A year’s gifts to one child above the annual exclusion need a gift tax return; no tax is computed."
      >
        <DataGrid
          label="Gifts"
          rows={gifts}
          columns={giftColumns}
          newRow={() => ({ child: 'Child', date: `${new Date().getFullYear() + 2}-06`, amount: 10_000 })}
          onChange={(rows) =>
            update((g) => {
              g.gifts = rows
            })
          }
        />
        {flags.map((f) => (
          <p key={`${f.child}${f.year}`} className="text-amber-700 text-xs dark:text-amber-400" role="status">
            {f.year}: gifts to {f.child} total ${Math.round(f.total).toLocaleString('en-US')}, above the $
            {Math.round(f.exclusion).toLocaleString('en-US')} exclusion{married ? ' for a couple' : ''}: file a gift tax
            return (Form 709).
          </p>
        ))}
      </Panel>
    )
  }
  if (goal.kind === 'debt-free' || goal.kind === 'debt-payoff') {
    const d = goal.debtFree ?? { debts: [], includeMortgage: goal.kind === 'debt-free', strategy: 'avalanche' as const }
    const sc = engineFile?.scenarios.find((x) => x.goals.some((g) => g.id === goal.id))
    if (!sc || !file) return null
    const set = (patch: Partial<typeof d>) =>
      update((g) => {
        g.debtFree = { ...d, ...patch }
      })
    return (
      <Panel
        title={goal.kind === 'debt-free' ? 'Debt-free date' : 'Debt payoff'}
        description="When the chosen debts are paid off under the plan’s payoff strategy (Setup › Debts), and the extra monthly payment that meets the goal’s date."
      >
        <FieldRow>
          {sc.debts.map((debt) => {
            const id = debt.id ?? debt.label
            const on = d.debts.length === 0 || d.debts.includes(id)
            return (
              <SwitchField
                key={id}
                label={debt.label}
                tip="Whether this debt counts toward the goal. With none chosen, every debt counts."
                checked={on}
                onChange={(v) => {
                  const all = sc.debts.map((x) => x.id ?? x.label)
                  const cur = d.debts.length === 0 ? all : d.debts
                  const next = v ? [...new Set([...cur, id])] : cur.filter((x) => x !== id)
                  set({ debts: next.length === all.length ? [] : next })
                }}
              />
            )
          })}
          <SwitchField
            label="Include the mortgage"
            tip="Whether the home’s mortgage counts toward being debt-free."
            checked={d.includeMortgage}
            onChange={(v) => set({ includeMortgage: v })}
          />
          <SelectField
            label="Extra goes to"
            tip="The strategy the extra payment needed is figured for."
            value={d.strategy}
            options={[
              { value: 'avalanche', label: 'Highest rate first' },
              { value: 'snowball', label: 'Smallest balance first' },
              { value: 'targeted', label: 'Chosen loan first' },
            ]}
            onChange={(v) => set({ strategy: v })}
          />
        </FieldRow>
        <DebtPayoffReport
          scenario={sc}
          baseYM={parseYM(file.household.baseDate)}
          settings={d}
          {...(goal.date ? { target: { date: goal.date, strategy: d.strategy } } : {})}
        />
        <p className="text-xs">
          <Link to="/building/debts" className="text-brand underline underline-offset-2">
            Debt payoff
          </Link>{' '}
          shows every debt and the mortgage.
        </p>
      </Panel>
    )
  }
  if (goal.kind === 'mortgage-paydown') {
    const sc = engineFile?.scenarios.find((x) => x.goals.some((g) => g.id === goal.id))
    const m = sc?.home?.mortgage
    const mortgageRow = debtRows?.find((r) => r.kind === 'mortgage' && r.debt !== null)
    if (!sc || !file) return null
    return (
      <Panel
        title="Mortgage paydown"
        description="Extra principal each month on the home’s mortgage: the payoff date, the interest saved, and investing the same money instead."
      >
        {m && (
          <FieldRow>
            <Field
              label="Extra principal per month"
              tip="Paid with each mortgage payment, all toward principal; it’s part of the plan’s spending."
              type="currency"
              value={m.extraMonthly ?? 0}
              min={0}
              onCommit={(v) => {
                if (!mortgageRow) return
                updatePlanDebt(
                  mortgageRow,
                  (e) => {
                    e.extraMonthly = Number(v)
                  },
                  'mortgage extra principal',
                )
              }}
            />
          </FieldRow>
        )}
        <MortgagePaydownReport scenario={sc} baseYM={parseYM(file.household.baseDate)} investReturn={0.06} />
      </Panel>
    )
  }
  if ((goal.kind === 'house' || goal.kind === 'second-home') && goal.house) {
    const h = goal.house
    const set = (patch: Partial<typeof h>) =>
      update((g) => {
        g.house = { ...h, ...patch }
      })
    // The engine's spending lines, by label: the budget's groups and the scenario's spending changes (P15.10).
    const es = engineFile?.scenarios.find((x) => x.goals.some((g) => g.id === goal.id))?.expenses
    const lines = [...new Set([...(es?.items ?? []), ...(es?.discretionary ?? [])].map((e) => e.label))]
    const pct = (
      label: string,
      tip: string,
      key: 'downPct' | 'closingPct' | 'rate' | 'pmiRate' | 'propertyTaxRate' | 'maintenanceRate' | 'sellingCostPct',
      max = 1,
    ) => (
      <Field
        label={label}
        tip={tip}
        type="percent"
        value={h[key]}
        min={0}
        max={max}
        onCommit={(v) => set({ [key]: Number(v) })}
      />
    )
    return (
      <Panel
        title={goal.kind === 'house' ? 'House purchase' : 'Second home'}
        description="The goal’s amount is the price in today’s dollars, grown by home prices to the purchase date. The down payment and closing costs are what the goal saves for; the rest is the mortgage."
      >
        <FieldRow>
          {pct('Down payment', 'The share of the price paid up front; below 20% the loan carries PMI.', 'downPct')}
          {pct('Closing costs', 'Closing costs as a share of the price, paid at purchase.', 'closingPct')}
          {pct('Mortgage rate', 'The loan’s annual interest rate at purchase.', 'rate', 0.2)}
          <Field
            label="Term (years)"
            tip="The loan’s term in years."
            type="integer"
            value={h.termYears}
            min={1}
            max={40}
            onCommit={(v) => set({ termYears: Number(v) })}
          />
          {pct(
            'PMI',
            'Private mortgage insurance, a yearly share of the loan, until the balance falls to 78% of the price.',
            'pmiRate',
          )}
          {pct('Property tax', 'Yearly property tax as a share of the price.', 'propertyTaxRate')}
          {pct('Maintenance', 'Yearly maintenance as a share of the price.', 'maintenanceRate')}
          <Field
            label="Insurance per year"
            tip="Homeowner’s insurance per year, in today’s dollars."
            type="currency"
            value={h.insurance}
            min={0}
            onCommit={(v) => set({ insurance: Number(v) })}
          />
          {goal.kind === 'house' && (
            <SelectField
              label="Rent line"
              tip="The spending that stops at purchase: the rent. Name a spending change (Setup › Spending) for the rent, or the Housing group."
              value={h.rentLine ?? ''}
              options={[{ value: '', label: '—' }, ...lines.map((l) => ({ value: l, label: l }))]}
              onChange={(v) => set({ rentLine: v || undefined })}
            />
          )}
          {goal.kind === 'second-home' && (
            <Field
              label="Sell in"
              tip="When the second home is sold, if ever; its net proceeds go to the taxable account."
              type="yearMonth"
              value={h.sellAt}
              optional
              onCommit={(v) => set({ sellAt: v ? String(v) : undefined })}
            />
          )}
          {pct(
            'Selling costs',
            'Selling costs as a share of the value, when it’s sold and in its equity.',
            'sellingCostPct',
          )}
        </FieldRow>
        {goal.kind === 'house' && (
          <p className="text-xs">
            <Link to="/building/rent-vs-buy" className="text-brand underline underline-offset-2">
              Rent vs. buy
            </Link>{' '}
            compares this purchase with renting.
          </p>
        )}
      </Panel>
    )
  }
  if (goal.kind === 'k12') {
    const k = goal.k12 ?? { startGrade: 0, endGrade: 12 }
    const grade = (n: number) => (n === 0 ? 'K' : String(n))
    const options = Array.from({ length: 13 }, (_, n) => ({ value: n, label: grade(n) }))
    return (
      <Panel
        title="K–12 tuition"
        description="The goal’s amount each school year, from the first grade through the last. A 529 can pay up to the yearly cap for K–12 tuition ($20,000 from 2026)."
      >
        <FieldRow>
          {childField}
          <SelectField
            label="First grade"
            tip="The first grade paid for; school years start in August (kindergarten at 5)."
            value={k.startGrade}
            options={options}
            onChange={(v) =>
              update((g) => {
                g.k12 = { ...k, startGrade: v }
              })
            }
          />
          <SelectField
            label="Last grade"
            tip="The last grade paid for."
            value={k.endGrade}
            options={options}
            onChange={(v) =>
              update((g) => {
                g.k12 = { ...k, endGrade: v }
              })
            }
          />
        </FieldRow>
      </Panel>
    )
  }
  return null
}

/** Net proceeds and the change in carrying costs at a downsizing, on the mean path [FR-GOAL-34]. */
function DownsizeReport({ goal }: { goal: GoalT }) {
  const prep = useEffectivePrepared()
  if (!prep || !goal.date || !prep.properties[0]) return null
  const y = Number(goal.date.slice(0, 4))
  const rows = runDeterministic(prep, fraKey(prep)).rows!
  const before = rows.find((r) => r.year === y - 1)
  const after = rows.find((r) => r.year === y + 1)
  if (!before || !after) return null
  const proceeds = (before.homeEquity ?? 0) / before.price
  const carrying = (after.housing ?? 0) / after.price - (before.housing ?? 0) / before.price
  return (
    <p className="text-sm" data-testid="downsize-report">
      Net proceeds about {money(proceeds)} (today’s dollars, before buying the next home); housing costs change by{' '}
      {carrying < 0 ? '−' : '+'}
      {money(Math.abs(carrying))} a year.
    </p>
  )
}

/**
 * Financial independence [FR-GOAL-20, D: OQ-BLD-26, RPT-BLD-9]: the assets needed at the goal's date from the plan's
 * spending after it, the chance of reaching them, the bridge check, and investable savings over time against the need.
 */
function IndependencePanel({ goal }: { goal: GoalT }) {
  const file = useEffectiveFile()
  const scenarioId = useDocument((x) => x.activeScenarioId)
  const prep = useEffectivePrepared()
  const detail = useGoalResults((x) => x.detail)
  if (!file || !scenarioId || !prep || !goal.date)
    return (
      <Panel
        title="Financial independence"
        description="Set the goal’s date: when savings should support the household without wages."
      >
        {null}
      </Panel>
    )
  const fi = fiAnalysis(file, scenarioId, parseYM(goal.date))
  const dy = Number(goal.date.slice(0, 4))
  let chance: number | null = null
  let fan: ReturnType<typeof fanSummary> = []
  if (detail) {
    fan = fanSummary(detail.liquid, detail.paths, detail.years, prep.baseYear)
    const yi = dy - 1 - prep.baseYear
    if (yi >= 0 && yi < detail.years) {
      let n = 0
      let ok = 0
      for (let p = 0; p < detail.paths; p++) {
        const v = detail.liquid[p * detail.years + yi]!
        if (Number.isNaN(v)) continue
        n++
        if (v >= fi.required) ok++
      }
      chance = n ? ok / n : null
    }
  }
  const data = fan.filter((p) => p.year <= dy + 5).map((p) => ({ ...p, outer: [p.p10, p.p90], inner: [p.p25, p.p75] }))
  return (
    <Panel
      title="Financial independence"
      description={`Savings that support the household without wages from ${goal.date}: the plan’s spending and taxes after then, less Social Security and other income, discounted at the savings’ expected real return (${(fi.realRate * 100).toFixed(1)}%).`}
    >
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 text-sm">
        <div className="rounded-md border p-2" data-testid="fi-required">
          <dt className="text-[11px] text-muted-foreground">Needed at {goal.date} (today’s $)</dt>
          <dd className="font-mono font-semibold">{money(fi.required)}</dd>
          <dd className="text-[11px] text-muted-foreground">25 × spending: {money(fi.ruleOfThumb)}</dd>
        </div>
        <div className="rounded-md border p-2" data-testid="fi-chance">
          <dt className="text-[11px] text-muted-foreground">Chance of having it</dt>
          <dd className="font-mono font-semibold">{chance === null ? '…' : `${Math.round(chance * 100)}%`}</dd>
          <dd className="text-[11px] text-muted-foreground">mean path: {money(fi.assetsAtDate)}</dd>
        </div>
        <div className="rounded-md border p-2" data-testid="fi-bridge">
          <dt className="text-[11px] text-muted-foreground">Bridge to {fi.bridge.endYear} (59½ and Social Security)</dt>
          <dd className={cn('font-mono font-semibold', !fi.bridge.ok && 'text-destructive')}>
            {fi.bridge.ok ? 'Covered' : 'Short'}
          </dd>
          <dd className="text-[11px] text-muted-foreground">
            reachable {money(fi.bridge.accessible)} of {money(fi.bridge.need)} needed
          </dd>
        </div>
      </dl>
      {data.length > 0 && (
        <ChartFrame
          title="Investable savings against the need (today’s $)"
          legend={[
            { label: 'Median', color: 'var(--band-line)' },
            { label: '25th–75th', color: 'var(--band-inner)', band: true },
            { label: '10th–90th', color: 'var(--band-outer)', band: true },
            { label: 'Needed', color: 'var(--chart-2)', dashed: true },
          ]}
          table={{
            columns: ['Year', 'p10', 'Median', 'p90'],
            rows: data.map((d) => [d.year, money(d.p10), money(d.p50), money(d.p90)]),
          }}
        >
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--grid-line)" />
              <XAxis dataKey="year" tick={AXIS} stroke="var(--grid-line)" />
              <YAxis tick={AXIS} tickFormatter={compactMoney} width={56} stroke="var(--grid-line)" />
              <Tooltip
                formatter={(v) =>
                  Array.isArray(v) ? v.map((x) => fullMoney(Number(x))).join(' – ') : fullMoney(Number(v))
                }
                contentStyle={{ fontSize: 11 }}
              />
              <Area dataKey="outer" stroke="none" fill="var(--band-outer)" isAnimationActive={false} />
              <Area dataKey="inner" stroke="none" fill="var(--band-inner)" isAnimationActive={false} />
              <Line dataKey="p50" stroke="var(--band-line)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <ReferenceLine y={fi.required} stroke="var(--chart-2)" strokeDasharray="4 3" />
            </ComposedChart>
          </ResponsiveContainer>
        </ChartFrame>
      )}
      <p className="text-xs">
        <Link to="/building/retirement-date" className="text-brand underline underline-offset-2">
          Earliest retirement
        </Link>{' '}
        searches each adult’s retirement year.
      </p>
    </Panel>
  )
}

/** Gift bunching compared with giving yearly, through the itemized deduction (FR-TAX-6) [FR-GOAL-26]. */
function BunchingPanel({
  goal,
  update,
}: {
  goal: GoalT
  update: (recipe: (g: GoalT) => void, label?: string) => void
}) {
  const file = useEffectiveFile()
  const scenarioId = useDocument((x) => x.activeScenarioId)
  const rows = file && scenarioId ? bunchingComparison(file, scenarioId, goal.id) : []
  return (
    <Panel
      title="Gift bunching"
      description="Give the same each year, but deduct several years’ gifts at once (to a donor-advised fund), so itemizing beats the standard deduction in those years. Only the deduction’s timing changes."
    >
      <FieldRow>
        <Field
          label="Bunch every (years)"
          tip="How many years’ gifts each deduction covers (1 deducts every year)."
          type="integer"
          value={goal.bunching!.years}
          min={1}
          max={10}
          onCommit={(x) =>
            update((g) => {
              g.bunching = { years: Number(x) }
            })
          }
        />
      </FieldRow>
      <table className={TABLE.compact} aria-label="Bunching compared">
        <thead>
          <tr className={HEAD_ROW}>
            <th className={thClass('compact')}>Deduct every</th>
            <th className={thClass('compact', true)}>Income tax over the gifts’ years</th>
            <th className={thClass('compact', true)}>Saved</th>
            <th className={thClass('compact')}>Itemizing in</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.years} className={cn(ROW.compact, r.years === goal.bunching!.years && 'font-semibold')}>
              <td className={tdClass('compact')}>{r.years === 1 ? 'year' : `${r.years} years`}</td>
              <td className={tdClass('compact', true)}>{money(r.tax)}</td>
              <td className={tdClass('compact', true)}>{money(r.saved)}</td>
              <td className={tdClass('compact')}>{r.itemizingYears.length ? r.itemizingYears.join(', ') : 'never'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-muted-foreground text-xs">Today’s dollars, on the plan’s mean path.</p>
    </Panel>
  )
}

/** Explain the reserve at the goal's date on the mean path [FR-UI-36]: start, saving, growth and payments. */
function ExplainReserve({ prep, goalIndex }: { prep: Prepared; goalIndex: number }) {
  const [state, setState] = useState<ExplainState>(null)
  const g = prep.goals[goalIndex]!
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          setState({
            explanation: explainGoalReserve(g, runDeterministic(prep, fraKey(prep)).rows!, g.firstNeedYear!),
            price: 1,
            source: 'The plan’s mean path',
          })
        }
      >
        Explain the reserve at {g.firstNeedYear}
      </Button>
      <ExplainDialog state={state} real={false} onClose={() => setState(null)} />
    </div>
  )
}

type Repair = NonNullable<GoalT['repairs']>[number]
const repairColumns: GridColumn<Repair>[] = [
  {
    id: 'name',
    header: 'Component',
    tip: 'What wears out: the roof, the HVAC, the water heater, appliances.',
    type: 'text',
    width: 140,
    get: (r) => r.name,
    set: (r, v) => ({ ...r, name: String(v) }),
  },
  {
    id: 'cost',
    header: 'Replacement cost',
    tip: 'What replacing it costs, in today’s dollars.',
    type: 'currency',
    width: 120,
    min: 0,
    get: (r) => r.cost,
    set: (r, v) => ({ ...r, cost: Number(v) }),
  },
  {
    id: 'life',
    header: 'Life (years)',
    tip: 'How many years it lasts.',
    type: 'integer',
    width: 90,
    min: 1,
    max: 100,
    get: (r) => r.life,
    set: (r, v) => ({ ...r, life: Number(v) }),
  },
  {
    id: 'last',
    header: 'Last replaced',
    tip: 'The year it was last replaced (or installed); it falls due a life later.',
    type: 'integer',
    width: 100,
    min: 1900,
    max: 2100,
    get: (r) => r.lastReplaced,
    set: (r, v) => ({ ...r, lastReplaced: Number(v) }),
  },
]

type Gift = NonNullable<GoalT['gifts']>[number]
const giftColumns: GridColumn<Gift>[] = [
  {
    id: 'child',
    header: 'Child',
    tip: 'Who the gift is for.',
    type: 'text',
    width: 120,
    get: (r) => r.child,
    set: (r, v) => ({ ...r, child: String(v) }),
  },
  {
    id: 'date',
    header: 'Date',
    tip: 'When the gift is given.',
    type: 'yearMonth',
    width: 90,
    get: (r) => r.date,
    set: (r, v) => ({ ...r, date: String(v) }),
  },
  {
    id: 'amount',
    header: 'Amount',
    tip: 'The gift in today’s dollars.',
    type: 'currency',
    width: 100,
    min: 0,
    get: (r) => r.amount,
    set: (r, v) => ({ ...r, amount: Number(v) }),
  },
  {
    id: 'note',
    header: 'For',
    tip: 'What it’s for: a wedding, help with a first home, a first car.',
    type: 'text',
    optional: true,
    width: 160,
    get: (r) => r.note,
    set: (r, v) => ({ ...r, note: v === undefined ? undefined : String(v) }),
  },
]

/**
 * Whether the household stays funded through a career break [FR-GOAL-14]: on the mean path, what's drawn from savings
 * during it (the saving beforehand that would cover it) and any year that falls short.
 */
function BreakReport({ goal }: { goal: GoalT }) {
  const prep = useEffectivePrepared()
  if (!prep || !goal.date) return null
  const from = Number(goal.date.slice(0, 4))
  const to = goal.end ? Number(goal.end.slice(0, 4)) : from
  const rows = runDeterministic(prep, fraKey(prep)).rows!.filter((r) => r.year >= from && r.year <= to)
  const drawn = rows.reduce((t, r) => t + (r.savingsDrawn ?? 0) / r.price, 0)
  const short = rows.filter((r) => r.shortfall > 1).map((r) => r.year)
  return (
    <p className="text-sm" data-testid="break-report">
      {short.length > 0
        ? `Savings run out during the break (${short.join(', ')}).`
        : drawn > 1
          ? `The household stays funded, drawing about ${money(drawn)} (today’s dollars) from savings during the break: saving that much beforehand would cover it.`
          : 'The household stays funded through the break without drawing on savings.'}
    </p>
  )
}
