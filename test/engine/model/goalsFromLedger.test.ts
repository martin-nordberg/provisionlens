import { describe, expect, test } from 'bun:test'
import { assembleScenario } from '@/engine/model/assemble.ts'
import { goalLedgerViews } from '@/engine/model/goalsFromLedger.ts'
import { loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { genBdlnId } from '@/ledger/budget/BdlnId.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { Goal, type GoalT, type PlanScenarioT } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.8 [FR-BUD-24, FR-BUD-20, FR-GOAL-1, Q12]: a budget line into a goal's funding account is the goal's year-1
// saving, shown the same in the budget and the plan; an earmark linked to a goal is its starting point and its saving
// (not spending or a home cost); a budget line for a goal is the goal's spending, not the budget's.

const TODAY = '2026-11-15'
type Cmd = { entity: string; method: string; input: Record<string, unknown> }

/** Sample S3 (a home, with an upkeep line each year), with year 1's budget saving $400 a month into Savings. */
async function setup(extra: (b: ReturnType<typeof buildSample>, year1: string) => Cmd[] = () => []) {
  const built = buildSample(SAMPLES.find((s) => s.id === 'S3')!, TODAY)
  const commands = built.commands as Cmd[]
  const year = Number(built.plan.household.baseDate.slice(0, 4))
  const budgetOf = (y: number) => commands.find((c) => c.method === 'createBudget' && c.input.year === y)!.input.id
  const year1 = budgetOf(year) as string
  // The upkeep lines are earmarked (this year's and next).
  for (const c of commands)
    if (c.method === 'createBudgetLine' && c.input.acctId === built.accounts.get('upkeep')) c.input.earmark = true
  const savings: Cmd = {
    entity: 'budgetLines',
    method: 'createBudgetLine',
    input: {
      id: genBdlnId(),
      bdgtId: year1,
      acctId: built.accounts.get('savings'),
      description: 'To savings',
      pattern: {
        kind: 'recurring',
        amount: 40_000,
        frequency: { unit: 'month', every: 1, day: 5 },
        anchor: `${year}-01-05`,
      },
    },
  }
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  await new LedgerSession(f.store, f.origId, () => {}).commandBatch([
    ...commands,
    savings,
    ...extra(built, year1),
  ] as never)
  const facts = await loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
  return { built, facts, year, scenario: built.plan.scenarios[0]! }
}

const goal = (g: Partial<GoalT> & { id: string }): GoalT =>
  Goal.parse({ kind: 'major-purchase', name: g.id, amount: 20_000, date: '2031-06', ...g })
const withGoals = (s: PlanScenarioT, goals: GoalT[]): PlanScenarioT => ({ ...s, goals })

describe('goals and the budget', () => {
  test('a goal saving from the budget saves the year-1 lines into its account, as a yearly amount', async () => {
    const { facts, scenario } = await setup()
    const s = withGoals(scenario, [
      goal({ id: 'car', funding: ['savings'], contribution: { plan: 'budget', period: 'month' } }),
    ])
    const view = goalLedgerViews(s, facts).get('car')!
    expect(view.lines.map((l) => [l.description, l.cents, l.sharedBy])).toEqual([['To savings', 480_000, 1]])
    expect(view.budgetYearly).toBe(480_000)
    // The same number in the plan: a fixed $4,800 a year.
    const g = assembleScenario(s, facts).goals[0]!
    expect(g.contribution).toEqual({ plan: 'fixed', amount: 4_800, period: 'year' })
  }, 30_000)

  test('two goals saving from the budget into one account split its lines', async () => {
    const { facts, scenario } = await setup()
    const budget = { plan: 'budget' as const, period: 'month' as const }
    const s = withGoals(scenario, [
      goal({ id: 'car', funding: ['savings'], contribution: budget }),
      goal({ id: 'trip', funding: ['savings'], contribution: budget }),
      goal({ id: 'own', funding: ['savings'], contribution: { plan: 'fixed', amount: 100, period: 'month' } }),
    ])
    const goals = assembleScenario(s, facts).goals
    expect(goals.map((g) => g.contribution.amount)).toEqual([2_400, 2_400, 100])
  }, 30_000)

  test('without a budget line, saving from the budget is nothing', async () => {
    const { facts, scenario } = await setup()
    const s = withGoals(scenario, [
      goal({ id: 'car', funding: ['cash'], contribution: { plan: 'budget', period: 'month' } }),
    ])
    expect(assembleScenario(s, facts).goals[0]!.contribution).toEqual({ plan: 'fixed', amount: 0, period: 'year' })
  }, 30_000)

  test('a linked earmark is the goal’s starting point and saving, and no longer the home’s upkeep cost', async () => {
    const { built, facts, scenario } = await setup()
    const upkeep = built.accounts.get('upkeep')!
    const balance = facts.earmarks!.get(upkeep)!
    // This year's upkeep line (1% of the home's value, in June) set aside, less this year's upkeep spending.
    const home = SAMPLES.find((d) => d.id === 'S3')!.balances.home ?? 0
    expect(balance).toBe(Math.round(home * 0.01 * 100) - (facts.yearToDate!.totals.get(upkeep) ?? 0))
    const s = withGoals(scenario, [
      goal({
        id: 'repairs',
        kind: 'repair-reserve',
        funding: ['cash'],
        earmark: upkeep,
        contribution: { plan: 'budget', period: 'month' },
      }),
    ])
    const view = goalLedgerViews(s, facts).get('repairs')!
    expect(view.earmark).toEqual({ acctId: upkeep, balance })
    const yearly = view.lines.find((l) => l.earmark)!.cents
    expect(yearly).toBeGreaterThan(0)
    const before = assembleScenario(scenario, facts)
    const after = assembleScenario(s, facts)
    expect(after.goals[0]!.setAside).toBe(Math.max(0, balance) / 100)
    expect(after.goals[0]!.contribution.amount).toBe(yearly / 100)
    expect(before.home!.costs.maintenance - after.home!.costs.maintenance).toBeCloseTo(yearly / 100, 6)
  }, 30_000)

  test('a budget line for a goal is the goal’s spending, while the goal is in the plan', async () => {
    const { facts, scenario, year } = await setup((b, year1) => [
      {
        entity: 'budgetLines',
        method: 'createBudgetLine',
        input: {
          id: genBdlnId(),
          bdgtId: year1,
          acctId: b.accounts.get('spend0'),
          description: 'New car',
          pattern: { kind: 'one-time', date: `${b.plan.household.baseDate.slice(0, 4)}-06-10`, amount: 2_500_000 },
          goalId: 'new-car',
        },
      },
    ])
    const spendingOf = (s: PlanScenarioT) => {
      const e = assembleScenario(s, facts).expenses
      return [...e.items, ...e.discretionary].filter((i) => i.label === 'New car')
    }
    expect(spendingOf(scenario).map((i) => [i.annual, i.start])).toEqual([[25_000, `${year}-06`]])
    const s = withGoals(scenario, [goal({ id: 'new-car', amount: 25_000, date: `${year}-06` })])
    expect(spendingOf(s)).toEqual([])
    expect(spendingOf(withGoals(scenario, [goal({ id: 'new-car', included: false })]))).toHaveLength(1)
  }, 30_000)

  test('this year’s saving: the funding accounts’ balance change since January 1', async () => {
    const { built, facts, scenario } = await setup()
    const s = withGoals(scenario, [goal({ id: 'car', funding: ['savings'] })])
    const v = goalLedgerViews(s, facts).get('car')!
    expect(v.thisYear).toEqual({ from: `${facts.asOf.slice(0, 4)}-01-01`, to: facts.asOf })
    expect(v.savedThisYear).toBe(facts.yearToDate!.totals.get(built.accounts.get('savings')!) ?? 0)
  }, 30_000)
})
