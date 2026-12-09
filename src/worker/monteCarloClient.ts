// Main-thread orchestration of Monte Carlo runs across the worker pool [FR-MC-1, NFR-SIM-1, FR-UI-9].

import { prepare } from '@/engine/model/prepare.ts'
import { coarseCandidates, refineCandidates } from '@/engine/recommend/grid.ts'
import { JOINT_SHORT_LIST } from '@/engine/recommend/joint.ts'
import { type CandidateMetrics, candidateMetrics } from '@/engine/recommend/metrics.ts'
import { type ObjectiveSettings, type Recommendation, recommend } from '@/engine/recommend/recommend.ts'
import { sensitivityVariants } from '@/engine/recommend/sensitivity.ts'
import {
  type CandidateSamples,
  concatSamples,
  type DetailShard,
  type GoalDetail,
  PATH_PERCENTILES,
  type PathPercentile,
  type PathStory,
  pathAtPercentile,
} from '@/engine/sim/monteCarlo.ts'
import type { YearRow } from '@/engine/sim/path.ts'
import type { EngineHousehold } from '@/schema/model.ts'
import type { WorkerPool } from './pool.ts'

export type McOptions = {
  paths: number
  seed: number
  candidates: number[]
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

function shards(paths: number, n: number): [number, number][] {
  const size = Math.ceil(paths / n)
  const out: [number, number][] = []
  for (let s = 0; s < paths; s += size) out.push([s, Math.min(paths, s + size)])
  return out
}

export async function runMonteCarlo(
  pool: WorkerPool,
  file: EngineHousehold,
  scenarioId: string,
  o: McOptions,
): Promise<CandidateSamples[]> {
  const parts = shards(o.paths, pool.size * 2)
  const done = new Array<number>(parts.length).fill(0)
  const results = await Promise.all(
    parts.map(([pathStart, pathEnd], i) =>
      pool.run(
        'mcShard',
        { file, scenarioId, seed: o.seed, pathStart, pathEnd, candidates: o.candidates },
        {
          signal: o.signal,
          onProgress: (d) => {
            done[i] = d
            o.onProgress?.(done.reduce((a, b) => a + b, 0) / o.paths)
          },
        },
      ),
    ),
  )
  return concatSamples(results)
}

export type Detail = {
  years: number
  paths: number
  liquid: Float32Array
  /** Real net worth: liquid, home equity, less debts (FR-BLD-5). */
  netWorth: Float32Array
  byAccount: Float32Array
  terminal: Float64Array
  /** Goal outcomes per path and reserves by year [FR-BLD-5, RPT-BLD-2]. */
  goals: GoalDetail
  /** Single paths at percentiles of after-tax estate (10th to 90th), with full year rows [FR-OUT-9]. */
  pctPaths: Record<PathPercentile, PercentilePath>
}

export type PercentilePath = {
  pct: PathPercentile
  /** Path index (re-run it with the same seed to explain a value). */
  path: number
  rows: YearRow[]
  story: PathStory
  /** After-tax estate in today's dollars (the ranking value). */
  estate: number
}

export async function runDetail(
  pool: WorkerPool,
  file: EngineHousehold,
  scenarioId: string,
  claim: number,
  o: Omit<McOptions, 'candidates'>,
): Promise<Detail> {
  const parts = shards(o.paths, pool.size * 2)
  const results: DetailShard[] = await Promise.all(
    parts.map(([pathStart, pathEnd]) =>
      pool.run('mcDetail', { file, scenarioId, seed: o.seed, pathStart, pathEnd, claim }, { signal: o.signal }),
    ),
  )
  const years = results[0]?.years ?? 0
  const nAcc = results[0] && years > 0 ? results[0].byAccount.length / results[0].liquid.length : 0
  const liquid = new Float32Array(o.paths * years)
  const netWorth = new Float32Array(o.paths * years)
  const byAccount = new Float32Array(o.paths * years * nAcc)
  const terminal = new Float64Array(o.paths)
  const G = results[0]?.goals.count ?? 0
  const goals: GoalDetail = {
    count: G,
    paid: new Uint8Array(o.paths * G),
    fromReserve: new Float32Array(o.paths * G),
    reserveAtDate: new Float32Array(o.paths * G),
    reserve: new Float32Array(o.paths * years * G),
    need: new Float32Array(o.paths * G),
    unpaid: new Float32Array(o.paths * G),
    mustHaves: new Uint8Array(o.paths),
  }
  let off = 0
  for (const r of results) {
    for (const k of ['paid', 'fromReserve', 'reserveAtDate', 'need', 'unpaid'] as const)
      (goals[k] as Float32Array).set(r.goals[k] as Float32Array, off * G)
    goals.reserve.set(r.goals.reserve, off * years * G)
    goals.mustHaves.set(r.goals.mustHaves, off)
    liquid.set(r.liquid, off * years)
    netWorth.set(r.netWorth, off * years)
    byAccount.set(r.byAccount, off * years * nAcc)
    terminal.set(r.terminal, off)
    off += r.terminal.length
  }
  // Each percentile path is one quick re-run; fetching all five up front makes switching instant.
  const picked = await Promise.all(
    PATH_PERCENTILES.map(async (pct): Promise<PercentilePath> => {
      const path = pathAtPercentile(terminal, pct)
      const r = await pool.run('pathStory', { file, scenarioId, seed: o.seed, path, claim }, { signal: o.signal })
      return { pct, path, rows: r.rows, story: r.story, estate: terminal[path]! }
    }),
  )
  const pctPaths = Object.fromEntries(picked.map((p) => [p.pct, p])) as Record<PathPercentile, PercentilePath>
  return { years, paths: o.paths, liquid, netWorth, byAccount, terminal, goals, pctPaths }
}

export type RecommendationRun = {
  metrics: CandidateMetrics[]
  recommendation: Recommendation | null
  /** Candidates evaluated (all of them unless the coarse→fine grid skipped some). */
  evaluated: number[]
}

/**
 * Evaluates candidates and recommends a claiming date [FR-REC-2]. With `refine`, yearly candidates run first and
 * only the quarterly ones within a year of the best follow.
 */
export async function runRecommendation(
  pool: WorkerPool,
  file: EngineHousehold,
  scenarioId: string,
  o: McOptions & { fra: number; objective: ObjectiveSettings; refine: boolean },
): Promise<RecommendationRun> {
  // Two people's claims: the deterministic prefilter picks the pairs to simulate [NFR-SIM-4].
  if (prepare(file, scenarioId).claimants.length === 2) {
    const short = await pool.run('jointPrefilter', { file, scenarioId, top: JOINT_SHORT_LIST }, { signal: o.signal })
    o = { ...o, candidates: short, refine: false }
  }
  const first = o.refine ? coarseCandidates(o.candidates, o.fra) : o.candidates
  const total = o.refine ? first.length + Math.min(8, o.candidates.length - first.length) : first.length
  const metrics: CandidateMetrics[] = []
  const phase = async (cands: number[], done: number) => {
    const samples = await runMonteCarlo(pool, file, scenarioId, {
      ...o,
      candidates: cands,
      onProgress: (f) => o.onProgress?.((done + f * cands.length) / Math.max(1, total)),
    })
    metrics.push(...samples.map(candidateMetrics))
  }
  await phase(first, 0)
  if (o.refine) {
    const best = recommend(metrics, o.objective)?.best.claim
    const more = best === undefined ? [] : refineCandidates(o.candidates, new Set(first), best)
    if (more.length) await phase(more, first.length)
  }
  metrics.sort((a, b) => a.claim - b.claim)
  o.onProgress?.(1)
  return { metrics, recommendation: recommend(metrics, o.objective), evaluated: metrics.map((m) => m.claim) }
}

export type SensitivityRow = {
  factor: string
  label: string
  claim: number | null
  floorsMet: boolean
  medianEstate: number
  successProb: number
}

/** Runs the recommendation for each sensitivity variant on the same paths [FR-REC-4]. */
export async function runSensitivity(
  pool: WorkerPool,
  file: EngineHousehold,
  scenarioId: string,
  o: Omit<McOptions, 'onProgress'> & { fra: number; objective: ObjectiveSettings; onProgress?: (f: number) => void },
): Promise<SensitivityRow[]> {
  const scenario = file.scenarios.find((s) => s.id === scenarioId)!
  const variants = sensitivityVariants(scenario)
  const rows: SensitivityRow[] = []
  for (const [i, v] of variants.entries()) {
    const varied = { ...file, scenarios: file.scenarios.map((s) => (s.id === scenarioId ? v.apply(s) : s)) }
    const r = await runRecommendation(pool, varied, scenarioId, {
      ...o,
      refine: o.candidates.length > 12,
      onProgress: (f) => o.onProgress?.((i + f) / variants.length),
    })
    const best = r.recommendation?.best
    rows.push({
      factor: v.factor,
      label: v.label,
      claim: best?.claim ?? null,
      floorsMet: r.recommendation?.floorsMet ?? false,
      medianEstate: best?.terminal.p50 ?? 0,
      successProb: best?.successProb ?? 0,
    })
  }
  return rows
}
