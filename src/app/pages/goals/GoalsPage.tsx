import { Link, Outlet } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { Field, FieldRow, Panel, SelectField } from '@/app/components/fields.tsx'
import { HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { EmptyState } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { ScenarioTabs } from '@/app/shell/ScenarioTabs.tsx'
import { money } from '@/app/views/console/KpiTiles.tsx'
import { Button } from '@/components/ui/button'
import { parseYM } from '@/engine/core/dates.ts'
import { convertible, convertToGoals } from '@/engine/goals/convert.ts'
import { debtGoalMet } from '@/engine/goals/debtFree.ts'
import { fiAnalysis } from '@/engine/goals/independence.ts'
import {
  type GoalStats,
  goalStats,
  handOffYear,
  mustHavesFunded,
  STATUS_LABEL,
  shareAtLeast,
  statusOf,
  timeline,
} from '@/engine/goals/report.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import { cn } from '@/lib/utils'
import type { GoalKindT, GoalT } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'
import { updateScenario, useActiveScenario, useEffectiveFile, useEffectivePrepared } from '@/state/scenario.ts'
import { NoFilePage } from '../home/NoPlensFile.tsx'
import { PageHeader } from '../PageHeader.tsx'
import { GoalTimeline, STATUS_CLASS } from './GoalTimeline.tsx'
import { GOAL_KINDS, kindOptions, newGoalId, whenText } from './goalKinds.ts'
import { useGoalResults, useGoalRunner } from './useGoalRunner.ts'

// The Goals section [FR-UI-19, FR-GOAL-36, D8]: every goal on one timeline whatever phase it falls in, the chance all
// must-haves are funded, and a page per goal. Scenario tabs show here (FR-UI-25).

export function GoalsLayout() {
  const hasFile = useDocument((s) => s.file !== null)
  const hasPlens = usePlensFile((s) => s.file !== null)
  useGoalRunner()
  if (!hasPlens) return <NoFilePage />
  return (
    <div className="flex h-full min-h-0 flex-col">
      {hasFile && <ScenarioTabs />}
      <div className="min-h-0 flex-1 overflow-auto">
        {hasFile ? (
          <Outlet />
        ) : (
          <div className="p-4">
            <EmptyState
              title="No plan yet"
              why="Goals belong to the plan: what you’re saving for, in either phase of life. Set up your household to start one, or try a sample to see goals at work."
              actions={
                <Button asChild size="sm">
                  <Link to="/onboarding">Set up your household</Link>
                </Button>
              }
            />
          </div>
        )}
      </div>
    </div>
  )
}

/** Each goal's stats from the goals run, when it matches the plan's goals. */
export function useGoalStats(prep: Prepared | null): { stats: (GoalStats | null)[]; mustHaves: number | null } {
  const detail = useGoalResults((s) => s.detail)
  const file = useEffectiveFile()
  const scenarioId = useDocument((s) => s.activeScenarioId)
  return useMemo(() => {
    if (!prep || !detail || detail.goals.count !== prep.goals.length)
      return { stats: prep?.goals.map(() => null) ?? [], mustHaves: null }
    return {
      stats: prep.goals.map((g) => {
        // Debt goals are met or not on the plan's payoff schedule (loans are deterministic) [FR-GOAL-22].
        const goal = prep.scenario.goals.find((x) => x.id === g.id)
        const debt = goal ? debtGoalMet(prep.scenario, goal, prep.baseYM) : null
        const st = goalStats(detail.goals, detail.paths, detail.years, prep.baseYear, g)
        if (debt) return { ...st, probability: debt.met ? 1 : 0, status: debt.met ? 'on-track' : 'off-track' }
        // Financial independence: the chance of having the savings it needs by its date [FR-GOAL-20].
        if (g.kind === 'financial-independence' && goal?.date && file && scenarioId) {
          const need = fiAnalysis(file, scenarioId, parseYM(goal.date)).required
          const chance = shareAtLeast(
            detail.liquid,
            detail.paths,
            detail.years,
            Number(goal.date.slice(0, 4)) - 1 - prep.baseYear,
            need,
          )
          return chance === null ? st : { ...st, probability: chance, status: statusOf(chance) }
        }
        return st
      }),
      mustHaves: prep.goals.some((g) => g.must) ? mustHavesFunded(detail.goals, detail.paths) : null,
    }
  }, [prep, detail, file, scenarioId])
}

const pct = (x: number) => `${Math.round(x * 100)}%`

export function GoalsPage() {
  const s = useActiveScenario()
  const prep = useEffectivePrepared()
  const running = useGoalResults((st) => st.status === 'running')
  const { stats, mustHaves } = useGoalStats(prep)
  if (!s || !prep) return null
  const items = timeline(prep)
  const hand = handOffYear(prep)
  const last = Math.max(prep.baseYear + 10, ...items.map((i) => i.end))
  const goals = s.goals.filter((g) => g.included)
  const onTrack = stats.filter((x) => x?.status === 'on-track').length
  return (
    <div className="grid max-w-6xl gap-4 p-4">
      <PageHeader
        title="Goals"
        description="Every goal on one timeline, whatever phase it falls in. Open a goal to change it and see its outlook."
      />
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2" aria-label="Goal outlook">
        <Tile
          id="must-haves"
          label="Must-haves funded"
          tip="The chance every must-have goal is paid in full."
          text={
            mustHaves === null ? (goals.some((g) => g.importance === 'must') ? '…' : 'No must-haves') : pct(mustHaves)
          }
          note={mustHaves === null ? undefined : `in ${pct(mustHaves)} of outcomes`}
        />
        <Tile id="goal-count" label="Goals" text={String(goals.length)} />
        <Tile
          id="on-track"
          label="On track"
          text={stats.some((x) => x) ? `${onTrack} of ${goals.length}` : running ? '…' : '—'}
        />
      </dl>
      {items.length > 0 ? (
        <div aria-busy={running}>
          <GoalTimeline
            items={items}
            from={prep.baseYear}
            to={last}
            handOff={hand}
            status={(i) => stats[i]?.status ?? null}
          />
        </div>
      ) : (
        <EmptyState
          title="No goals yet"
          why="Goals are what you’re saving or planning for: an emergency fund, college, a home, retirement travel. Each one shows its chance of being funded, and the plan funds it while you work and from savings later."
          actions={<span className="text-sm">Add one below, or let the setup suggest some:</span>}
        />
      )}
      <ConvertOffer />
      {goals.length > 0 && <GoalTable goals={goals} stats={stats} />}
      <AddGoal accounts={s.accounts.map((a) => a.id ?? a.label ?? '').filter(Boolean)} />
    </div>
  )
}

/**
 * ssmodel's one-time expenses and home sale plan, offered as goals [FR-GOAL-40, D: OQ-BLD-32]: the plan's results
 * don't change, and each becomes a goal with its own outlook. One undo step.
 */
function ConvertOffer() {
  const s = useActiveScenario()
  const items = s ? convertible(s) : []
  if (items.length === 0) return null
  return (
    <section
      aria-label="Convert to goals"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3 text-sm"
    >
      <span>
        This plan has {items.length === 1 ? 'an item' : `${items.length} items`} that can become goals:{' '}
        {items.join(', ')}. Its results stay the same.
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          updateScenario((sc) => {
            const c = convertToGoals(JSON.parse(JSON.stringify(sc)))
            sc.goals = c.scenario.goals
            sc.expenses = c.scenario.expenses
          }, 'convert to goals')
        }
      >
        Convert to goals
      </Button>
    </section>
  )
}

function Tile({
  id,
  label,
  text,
  note,
  tip,
}: {
  id: string
  label: string
  text: string
  note?: string
  tip?: string
}) {
  return (
    <div className="rounded-md border p-2" data-testid={`tile-${id}`} title={tip}>
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="font-mono font-semibold text-sm tabular-nums">{text}</dd>
      {note && <dd className="text-[11px] text-muted-foreground">{note}</dd>}
    </div>
  )
}

function GoalTable({ goals, stats }: { goals: GoalT[]; stats: (GoalStats | null)[] }) {
  return (
    <section aria-label="Goal list" className="overflow-auto rounded-lg border">
      <table className={cn(TABLE.compact, 'w-full')}>
        <thead>
          <tr className={HEAD_ROW}>
            <th className={thClass('compact')}>Goal</th>
            <th className={thClass('compact')}>Kind</th>
            <th className={thClass('compact')}>When</th>
            <th className={thClass('compact', true)}>Amount</th>
            <th className={thClass('compact')}>Importance</th>
            <th className={thClass('compact')}>Funded from</th>
            <th className={thClass('compact', true)}>Chance funded</th>
            <th className={thClass('compact')}>Status</th>
          </tr>
        </thead>
        <tbody>
          {goals.map((g, i) => {
            const st = stats[i]
            return (
              <tr key={g.id} className={ROW.compact}>
                <td className={tdClass('compact')}>
                  <Link to="/goals/$goalId" params={{ goalId: g.id }} className="text-brand hover:underline">
                    {g.name}
                  </Link>
                </td>
                <td className={tdClass('compact')}>{GOAL_KINDS[g.kind].label}</td>
                <td className={tdClass('compact')}>{whenText(g)}</td>
                <td className={tdClass('compact', true)}>
                  {money(g.amount)}
                  {g.end && !g.every ? '/yr' : ''}
                </td>
                <td className={tdClass('compact')}>{g.importance === 'must' ? 'Must-have' : 'Nice-to-have'}</td>
                <td className={tdClass('compact')}>{g.funding.join(', ') || 'As it falls due'}</td>
                <td className={tdClass('compact', true)}>{st ? pct(st.probability) : '…'}</td>
                <td className={tdClass('compact')}>
                  {st ? (
                    <span className="flex items-center gap-1">
                      <span aria-hidden className={cn('inline-block size-2.5 rounded-sm', STATUS_CLASS[st.status])} />
                      {STATUS_LABEL[st.status]}
                    </span>
                  ) : (
                    '…'
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

function AddGoal({ accounts }: { accounts: string[] }) {
  const [kind, setKind] = useState<GoalKindT>('major-purchase')
  const [name, setName] = useState('')
  const [amount, setAmount] = useState<number>(10_000)
  const [date, setDate] = useState<string>(`${new Date().getFullYear() + 3}-06`)
  const [importance, setImportance] = useState<'must' | 'nice'>('must')
  const [fund, setFund] = useState('')
  const add = () => {
    const d = GOAL_KINDS[kind]
    updateScenario((s) => {
      s.goals.push({
        id: newGoalId(),
        kind,
        name: name.trim() || d.label,
        amount,
        dollars: 'today',
        // College and K–12 start from the child's birth date unless a date is set on the goal's page.
        ...(kind === 'college' || kind === 'k12' || kind === 'travel-phase' ? {} : { date }),
        index: 'inflation',
        priority: 5,
        importance,
        funding: fund ? [fund] : [],
        contribution: { plan: fund ? 'required' : 'none', period: 'month' },
        perPerson: false,
        included: true,
        ...d.defaults,
      })
    }, 'add goal')
    setName('')
  }
  return (
    <section aria-label="Add a goal">
      <Panel title="Add a goal" description="Start from a kind; open the goal afterwards for every setting.">
        <FieldRow>
          <SelectField
            label="Kind"
            tip="What the goal is for; each kind fills in sensible defaults."
            value={kind}
            options={kindOptions}
            onChange={setKind}
          />
          <Field
            label="Name"
            tip="A name for the goal, shown on the timeline."
            type="text"
            value={name}
            optional
            placeholder={GOAL_KINDS[kind].label}
            onCommit={(v) => setName(String(v ?? ''))}
          />
          <Field
            label="Amount (today’s $)"
            tip="What the goal costs, in today’s dollars; it grows with inflation until it falls due."
            type="currency"
            value={amount}
            min={0}
            onCommit={(v) => setAmount(Number(v))}
          />
          <Field
            label="Date"
            tip="The month the money is needed."
            type="yearMonth"
            value={date}
            onCommit={(v) => setDate(String(v))}
          />
          <SelectField
            label="Importance"
            tip="Must-have goals count toward success and are funded before nice-to-have goals of the same priority."
            value={importance}
            options={[
              { value: 'must', label: 'Must-have' },
              { value: 'nice', label: 'Nice-to-have' },
            ]}
            onChange={setImportance}
          />
          <SelectField
            label="Funded from"
            tip="An account that saves for this goal; its balance is the starting point. None pays the goal when it falls due."
            value={fund}
            options={[{ value: '', label: 'None (pay when due)' }, ...accounts.map((a) => ({ value: a, label: a }))]}
            onChange={setFund}
          />
        </FieldRow>
        <div>
          <Button size="sm" onClick={add}>
            Add goal
          </Button>
        </div>
      </Panel>
    </section>
  )
}
