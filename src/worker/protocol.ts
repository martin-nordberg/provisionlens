// Messages between the UI thread and engine workers [NFR-ARCH-2]. Cancellation terminates the worker, so there
// is no cancel message: long synchronous engine loops could not receive one anyway.
import type { FlexResult } from '@/engine/goals/earliestDate.ts'
import type { RetirementSearch } from '@/engine/goals/independence.ts'
import type { CandidateSamples, DetailShard, StoryPath } from '@/engine/sim/monteCarlo.ts'
import type { EngineHousehold } from '@/schema/model.ts'

export type TaskKind = keyof TaskMap

export type ScenarioRef = { file: EngineHousehold; scenarioId: string }

/** Request/response payloads per task kind. */
export interface TaskMap {
  ping: { req: { value: number }; res: { value: number } }
  rngSample: { req: { seed: number; paths: number[]; count: number }; res: { draws: number[][] } }
  mcShard: {
    req: ScenarioRef & { seed: number; pathStart: number; pathEnd: number; candidates: number[] }
    res: CandidateSamples[]
  }
  mcDetail: { req: ScenarioRef & { seed: number; pathStart: number; pathEnd: number; claim: number }; res: DetailShard }
  pathStory: { req: ScenarioRef & { seed: number; path: number; claim: number }; res: StoryPath }
  /** The short list of claiming pairs for Monte Carlo [NFR-SIM-4]. */
  jointPrefilter: { req: ScenarioRef & { top: number }; res: number[] }
  /** A flexible goal's earliest affordable date [FR-GOAL-11]. */
  earliestDate: { req: ScenarioRef & { goalId: string; paths: number; seed: number }; res: FlexResult }
  /** The earliest retirement date for one adult at each success threshold [FR-RET-8]. */
  earliestRetirement: {
    req: ScenarioRef & { person: 'person1' | 'person2'; thresholds: number[]; paths: number; seed: number }
    res: RetirementSearch
  }
}

export type ToWorker = { id: number; kind: TaskKind; payload: unknown }

export type FromWorker =
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'result'; payload: unknown }
  | { id: number; type: 'error'; message: string }
