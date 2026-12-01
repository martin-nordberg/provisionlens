import { useEffect } from 'react'
import { create } from 'zustand'
import { fraKey } from '@/engine/recommend/claims.ts'
import { shownClaim, useConsole } from '@/state/consoleStore.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useEffectiveFile, useEffectivePrepared } from '@/state/scenario.ts'
import { getPool } from '@/worker/browserPool.ts'
import { type Detail, runDetail } from '@/worker/monteCarloClient.ts'

// Monte Carlo for the Goals pages [FR-BLD-5, RPT-BLD-1, RPT-BLD-2, RPT-BLD-7, RPT-LIFE-1]: the per-path detail (goal
// outcomes, reserves and net worth by year) at the claiming date the Console shows, or at full retirement age before
// the Console has run, on as many paths as the Console's detail (so the net worth fan is the Console's). It reruns when
// the plan or a what-if changes, and cancels a run that's out of date.

const GOAL_PATHS = 2000

type GoalResults = {
  detail: Detail | null
  status: 'idle' | 'running' | 'done' | 'error'
  error: string | null
  set(patch: Partial<Omit<GoalResults, 'set'>>): void
}

export const useGoalResults = create<GoalResults>()((set) => ({
  detail: null,
  status: 'idle',
  error: null,
  set: (patch) => set(patch),
}))

export function useGoalRunner() {
  const file = useEffectiveFile()
  const prep = useEffectivePrepared()
  const scenarioId = useDocument((s) => s.activeScenarioId)
  const consoleClaim = useConsole((s) => shownClaim(s))
  useEffect(() => {
    const set = useGoalResults.getState().set
    if (!file || !prep || !scenarioId) {
      set({ detail: null, status: 'idle' })
      return
    }
    const ac = new AbortController()
    set({ status: 'running', error: null })
    const timer = setTimeout(async () => {
      try {
        const detail = await runDetail(getPool(), file, scenarioId, consoleClaim ?? fraKey(prep), {
          paths: Math.min(GOAL_PATHS, prep.scenario.simulation.paths),
          seed: prep.scenario.simulation.seed,
          signal: ac.signal,
        })
        set({ detail, status: 'done' })
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError'))
          set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
      }
    }, 300)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
  }, [file, prep, scenarioId, consoleClaim])
}
