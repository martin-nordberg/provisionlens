import type { Prepared } from '../model/prepare.ts'
import { type FanPoint, fanSummary } from '../recommend/fan.ts'
import { type Percentiles, percentiles } from '../recommend/metrics.ts'
import type { GoalDetail } from '../sim/monteCarlo.ts'
import { futureNeed, levelContribution } from './fund.ts'
import type { EngineGoal } from './model.ts'

// Each goal's outputs across paths [FR-BLD-5, RPT-BLD-1, RPT-BLD-2, RPT-BLD-7]: the chance it's fully funded, its
// status, the reserve at its date and over time (median and bands, today's dollars), and the contribution that keeps
// it on track. A goal saved for in its own fund is "fully funded" when its reserve pays its needs (within 1%); a goal
// paid as it falls due is when the path pays it in full.

export type GoalStatus = 'on-track' | 'at-risk' | 'off-track'

/** At least this chance of full funding is on track; at least AT_RISK is at risk; below it, off track. */
export const ON_TRACK = 0.8
export const AT_RISK = 0.5

export const statusOf = (p: number): GoalStatus => (p >= ON_TRACK ? 'on-track' : p >= AT_RISK ? 'at-risk' : 'off-track')

export const STATUS_LABEL: Record<GoalStatus, string> = {
  'on-track': 'On track',
  'at-risk': 'At risk',
  'off-track': 'Off track',
}

export interface GoalStats {
  /** The chance the goal is fully funded. */
  probability: number
  status: GoalStatus
  /** The chance every need is paid (from any source). */
  paidProb: number
  /** The average share of its needs paid from its own reserve. */
  fromReserve: number
  /** The reserve at its first need (today's dollars), when it has a fund. */
  reserveAtDate: Percentiles | null
  /** The reserve by year (today's dollars), when it has a fund. */
  reserve: FanPoint[]
  /** What it needs over the path (today's dollars, mean) and what goes unpaid (mean). */
  need: number
  unpaid: number
}

/** Whether a goal is saved for in its own fund (otherwise it's paid as it falls due). */
export const savedFor = (g: EngineGoal) => g.fund >= 0 && g.contribution.plan !== 'none'

export function goalStats(d: GoalDetail, paths: number, years: number, baseYear: number, g: EngineGoal): GoalStats {
  const G = d.count
  const i = g.index
  let paid = 0
  let full = 0
  let fromReserve = 0
  let need = 0
  let unpaid = 0
  const atDate: number[] = []
  for (let p = 0; p < paths; p++) {
    const k = p * G + i
    paid += d.paid[k]!
    const fr = d.fromReserve[k]!
    fromReserve += fr
    if (fr >= 0.99) full++
    need += d.need[k]!
    unpaid += d.unpaid[k]!
    const a = d.reserveAtDate[k]!
    if (!Number.isNaN(a)) atDate.push(a)
  }
  const n = Math.max(1, paths)
  const probability = savedFor(g) ? full / n : paid / n
  let reserve: FanPoint[] = []
  if (g.fund >= 0) {
    const series = new Float32Array(paths * years)
    for (let p = 0; p < paths; p++)
      for (let y = 0; y < years; y++) series[p * years + y] = d.reserve[(p * years + y) * G + i]!
    reserve = fanSummary(series, paths, years, baseYear)
  }
  return {
    probability,
    status: statusOf(probability),
    paidProb: paid / n,
    fromReserve: fromReserve / n,
    reserveAtDate: g.fund >= 0 && atDate.length > 0 ? percentiles(atDate) : null,
    reserve,
    need: need / n,
    unpaid: unpaid / n,
  }
}

/** The chance every must-have goal is paid in full [FR-GOAL-10, RPT-BLD-7]. */
export function mustHavesFunded(d: GoalDetail, paths: number): number {
  let met = 0
  for (let p = 0; p < paths; p++) met += d.mustHaves[p]!
  return paths > 0 ? met / paths : 0
}

/**
 * "What it takes" from the base year [FR-BLD-5, D: OQ-BLD-21]: the level yearly amount (base-date dollars) that,
 * saved in the goal's fund until its first need, covers its needs with inflation at its mean and the fund keeping up
 * with inflation (planningRate); null for a goal without a fund or needs.
 */
export function requiredContribution(prep: Prepared, g: EngineGoal): number | null {
  if (g.fund < 0 || g.firstNeedYear === null) return null
  const asm = prep.scenario.assumptions
  const gap = futureNeed(g, 0, 1, asm.inflation.mean, prep.scenario.healthcare.medicalInflationSpread) - g.startReserve
  return gap <= 0 ? 0 : levelContribution(g, 0, gap, asm.inflation.mean)
}

/** A goal's place on the timeline: its first and last need (or its date), and which phase it falls in. */
export interface TimelineItem {
  goal: EngineGoal
  start: number
  end: number
  phase: 'working' | 'retirement' | 'both'
}

/** The year the household stops working: the later adult's retirement year (null without a work model). */
export function handOffYear(prep: Prepared): number | null {
  const ys = prep.people.filter((p) => p.present && p.retireYM !== null).map((p) => Math.floor(p.retireYM! / 12))
  return ys.length ? Math.max(...ys) : null
}

export function timeline(prep: Prepared): TimelineItem[] {
  const hand = handOffYear(prep)
  return prep.goals.map((g) => {
    const date = g.dateYM === null ? null : Math.floor(g.dateYM / 12)
    const start = g.firstNeedYear ?? date ?? prep.baseYear
    const end = g.lastNeedYear ?? start
    const phase = hand === null ? 'retirement' : end < hand ? 'working' : start >= hand ? 'retirement' : 'both'
    return { goal: g, start, end, phase }
  })
}

/** The share of paths whose value in year index `yi` is at least `need` (null when no path is alive then). */
export function shareAtLeast(
  series: Float32Array,
  paths: number,
  years: number,
  yi: number,
  need: number,
): number | null {
  if (yi < 0 || yi >= years) return null
  let n = 0
  let ok = 0
  for (let p = 0; p < paths; p++) {
    const v = series[p * years + yi]!
    if (Number.isNaN(v)) continue
    n++
    if (v >= need) ok++
  }
  return n ? ok / n : null
}
