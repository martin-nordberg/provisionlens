import { create } from 'zustand'
import type { YM } from '@/engine/core/dates.ts'
import type { CandidateMetrics } from '@/engine/recommend/metrics.ts'
import type { OptionRecommendation } from '@/engine/recommend/pension.ts'
import type { Recommendation } from '@/engine/recommend/recommend.ts'
import type { PathPercentile } from '@/engine/sim/monteCarlo.ts'
import type { Detail } from '@/worker/monteCarloClient.ts'

export type RunResult = {
  metrics: CandidateMetrics[]
  recommendation: Recommendation | null
  paths: number
  /** True for the quick low-path preview run [FR-UI-9]. */
  preview: boolean
  /** Recommendation with inheritances removed, on the same paths [FR-INH-6]; absent when there are none. */
  withoutInheritance?: Recommendation | null
  /** Each pending pension choice, its options run at the recommended claiming date on the same paths [P15.12]. */
  pensions?: PensionComparison[]
}

export type PensionComparison = {
  /** The choice's label, to tell a stale result from a current one after the choices change. */
  label: string
  /** The choice's index in the scenario's `income.choices`. */
  index: number
  claim: YM
  rec: OptionRecommendation | null
}

export type Phase = 'working' | 'retirement' | 'all'

export type Baseline = { label: string; result: RunResult; detail: Detail | null }

/** A lever value being dragged: applied to the deterministic preview before it is committed [FR-UI-9]. */
export type Draft = { path: string; value: unknown } | null

type ConsoleState = {
  /** Claiming date being inspected (claim-age lever); null = the recommended date. */
  inspect: YM | null
  status: 'idle' | 'running' | 'done' | 'error'
  progress: number
  error: string | null
  result: RunResult | null
  detail: Detail | null
  detailClaim: YM | null
  /** Which single path the strip, income and tax charts show: a percentile of after-tax estate [FR-OUT-9]. */
  pathPct: PathPercentile
  /** Inputs changed since the results were computed (results are dimmed). */
  stale: boolean
  draft: Draft
  baseline: Baseline | null
  /** The part of the timeline shown: the working years, retirement, or the whole life [FR-UI-21, D: OQ-UI-4]. */
  phase: Phase
  /** Cancels the run in flight (set by the runner). */
  cancel: (() => void) | null
  set(patch: Partial<Omit<ConsoleState, 'set'>>): void
}

export const useConsole = create<ConsoleState>()((set) => ({
  inspect: null,
  status: 'idle',
  progress: 0,
  error: null,
  result: null,
  detail: null,
  detailClaim: null,
  pathPct: 50,
  stale: false,
  draft: null,
  baseline: null,
  phase: 'all',
  cancel: null,
  set: (patch) => set(patch),
}))

/** Pins the current full (non-preview) results as the baseline [FR-UI-10]; false if there is nothing to pin. */
export function pinBaseline(scenarioName: string): boolean {
  const { result, detail, set } = useConsole.getState()
  if (!result || result.preview) return false
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  set({ baseline: { label: `${scenarioName}, ${time}`, result, detail } })
  return true
}

/** The claiming date the Console shows: the inspected one, else the recommendation. */
export function shownClaim(s: { inspect: YM | null; result: RunResult | null }): YM | null {
  return s.inspect ?? s.result?.recommendation?.best.claim ?? null
}
