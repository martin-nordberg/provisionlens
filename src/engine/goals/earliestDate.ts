import type { EngineHousehold } from '../../schema/model.ts'
import { formatYM, parseYM } from '../core/dates.ts'
import { prepare } from '../model/prepare.ts'
import { fraKey } from '../recommend/claims.ts'
import { runDeterministic } from '../sim/deterministic.ts'
import { drawContext, drawPath } from '../sim/monteCarlo.ts'
import type { PathSummary } from '../sim/path.ts'
import { runPath } from '../sim/path.ts'
import { savedFor } from './report.ts'

// The earliest affordable date of a flexible goal [FR-GOAL-11, D: OQ-BLD-22]: the first date in its range, a year
// apart from the earliest, at which the goal itself is funded and every must-have goal still is, each with at least
// the target probability. Each run uses one date for every path (the date doesn't move path by path). The search is
// deterministic first (the mean path), then confirmed by Monte Carlo: forward from the deterministic answer while it
// falls short, back while the year before also passes.

export interface FlexOptions {
  paths: number
  seed: number
  /** The probability each goal must reach (the scenario's goal target unless given). */
  target?: number
}

export interface FlexCandidate {
  date: string
  /** The goal and the must-haves are all funded on the mean path. */
  deterministic: boolean
  /** The lowest probability among the goal and the must-haves, when Monte Carlo checked this date. */
  probability?: number
}

export interface FlexResult {
  candidates: FlexCandidate[]
  /** The earliest affordable date, or null when no date in the range is. */
  earliest: string | null
  probability: number | null
}

/** The file with one goal's date set (the run uses it for every path). */
export function withGoalDate(file: EngineHousehold, scenarioId: string, goalId: string, date: string): EngineHousehold {
  return {
    ...file,
    scenarios: file.scenarios.map((s) =>
      s.id === scenarioId ? { ...s, goals: s.goals.map((g) => (g.id === goalId ? { ...g, date } : g)) } : s,
    ),
  }
}

/** A flexible goal's candidate dates: its earliest date, then a year at a time through its latest. */
export function candidateDates(earliest: string, latest: string): string[] {
  const out: string[] = []
  for (let m = parseYM(earliest); m <= parseYM(latest); m += 12) out.push(formatYM(m))
  return out
}

/** The goals that must be funded at a candidate date: the flexible goal and every must-have goal (indexes). */
function watched(file: EngineHousehold, scenarioId: string, goalId: string) {
  const prep = prepare(file, scenarioId)
  const goal = prep.goals.find((g) => g.id === goalId)
  if (!goal) throw new Error(`no goal ${goalId} in the plan`)
  return { prep, list: prep.goals.filter((g) => g.index === goal.index || g.must) }
}

/** Whether one path funds a goal: from its own reserve when it's saved for, otherwise paid in full. */
function fundedOn(s: PathSummary, g: { index: number; fund: number; contribution: { plan: string } }): boolean {
  const o = s.goals
  if (!o) return false
  return savedFor(g as Parameters<typeof savedFor>[0]) ? o.fromReserve[g.index]! >= 0.99 : o.paidInFull[g.index] === 1
}

/** On the mean path, whether the goal and every must-have are funded with the goal at `date`. */
export function deterministicFunded(file: EngineHousehold, scenarioId: string, goalId: string, date: string): boolean {
  const { prep, list } = watched(withGoalDate(file, scenarioId, goalId, date), scenarioId, goalId)
  const s = runDeterministic(prep, fraKey(prep), false).summary
  return list.every((g) => fundedOn(s, g))
}

/** The lowest probability, across the goal and every must-have, of being funded with the goal at `date`. */
export function fundedProbability(
  file: EngineHousehold,
  scenarioId: string,
  goalId: string,
  date: string,
  o: FlexOptions,
): number {
  const { prep, list } = watched(withGoalDate(file, scenarioId, goalId, date), scenarioId, goalId)
  const ctx = drawContext(prep)
  const claim = fraKey(prep)
  const funded = new Array<number>(list.length).fill(0)
  for (let p = 0; p < o.paths; p++) {
    const s = runPath(prep, claim, drawPath(ctx, o.seed, p), { recordRows: false }).summary
    for (const [k, g] of list.entries()) if (fundedOn(s, g)) funded[k]!++
  }
  return Math.min(...funded.map((f) => f / o.paths))
}

export function earliestAffordable(
  file: EngineHousehold,
  scenarioId: string,
  goalId: string,
  o: FlexOptions,
): FlexResult {
  const scenario = file.scenarios.find((s) => s.id === scenarioId)!
  const goal = scenario.goals.find((g) => g.id === goalId)
  if (!goal?.flexible) throw new Error('not a flexible goal')
  const target = o.target ?? scenario.goalSettings.targetProbability
  const candidates: FlexCandidate[] = candidateDates(goal.flexible.earliest, goal.flexible.latest).map((date) => ({
    date,
    deterministic: deterministicFunded(file, scenarioId, goalId, date),
  }))
  const n = candidates.length
  const prob = (i: number) => {
    const c = candidates[i]!
    c.probability ??= fundedProbability(file, scenarioId, goalId, c.date, o)
    return c.probability
  }
  let i = candidates.findIndex((c) => c.deterministic)
  if (i < 0) i = n - 1
  // Forward while Monte Carlo falls short.
  while (i < n && prob(i) < target) i++
  if (i >= n) return { candidates, earliest: null, probability: null }
  // Back while the year before also passes.
  while (i > 0 && prob(i - 1) >= target) i--
  return { candidates, earliest: candidates[i]!.date, probability: prob(i) }
}
