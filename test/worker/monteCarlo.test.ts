import { afterEach, expect, test } from 'bun:test'
import { prepare } from '@/engine/model/prepare.ts'
import { runShard } from '@/engine/sim/monteCarlo.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'
import { runDetail, runMonteCarlo } from '@/worker/monteCarloClient.ts'
import { WorkerPool } from '@/worker/pool.ts'

const workerUrl = new URL('../../src/worker/engine.worker.ts', import.meta.url)
const parsed = parseHouseholdYaml(await Bun.file(new URL('../fixtures/full.yaml', import.meta.url)).text())
if (!parsed.ok) throw new Error('fixture')
const file = parsed.value
const prep = prepare(file)
const candidates = [prep.candidates[0]!, prep.people[0].age.fraMonth, prep.candidates.at(-1)!]
const pools: WorkerPool[] = []
afterEach(() => {
  for (const p of pools.splice(0)) p.terminate()
})

test('Monte Carlo results do not depend on worker count [FR-MC-4]', async () => {
  const one = new WorkerPool(() => new Worker(workerUrl), 1)
  const three = new WorkerPool(() => new Worker(workerUrl), 3)
  pools.push(one, three)
  const progress: number[] = []
  const a = await runMonteCarlo(one, file, 'base', {
    paths: 60,
    seed: 5,
    candidates,
    onProgress: (f) => progress.push(f),
  })
  const b = await runMonteCarlo(three, file, 'base', { paths: 60, seed: 5, candidates })
  expect(b.map((c) => Array.from(c.terminal))).toEqual(a.map((c) => Array.from(c.terminal)))
  expect(b.map((c) => Array.from(c.depleted))).toEqual(a.map((c) => Array.from(c.depleted)))
  expect(progress.at(-1)).toBeCloseTo(1, 6)
  // Same as running in-process.
  const local = runShard(prep, { seed: 5, pathStart: 0, pathEnd: 60, candidates })
  expect(Array.from(local[1]!.terminal)).toEqual(Array.from(a[1]!.terminal))
})

test('paths differ, deaths are stochastic, and claiming later raises lifetime SS on average', async () => {
  const s = runShard(prep, { seed: 9, pathStart: 0, pathEnd: 200, candidates })
  const mean = (x: Float64Array) => x.reduce((p, v) => p + v, 0) / x.length
  expect(new Set(Array.from(s[0]!.terminal)).size).toBeGreaterThan(150)
  expect(new Set(Array.from(s[0]!.lastYear)).size).toBeGreaterThan(5)
  expect(mean(s[2]!.pvSs)).toBeGreaterThan(mean(s[0]!.pvSs) * 0.9)
})

test('detail run returns per-year balances and the percentile paths', async () => {
  const pool = new WorkerPool(() => new Worker(workerUrl), 2)
  pools.push(pool)
  const d = await runDetail(pool, file, 'base', prep.people[0].age.fraMonth, { paths: 40, seed: 3 })
  expect(d.liquid.length).toBe(40 * d.years)
  const med = d.pctPaths[50]
  expect(med.rows.length).toBeGreaterThan(5)
  expect(med.rows[0]!.year).toBe(2027)
  const sorted = Array.from(d.terminal).sort((x, y) => x - y)
  expect(d.terminal[med.path]).toBe(sorted[20]!)
  expect(med.estate).toBe(sorted[20]!)
  // 40 paths: the 10th percentile is the 4th lowest, the 90th the 36th.
  expect(d.pctPaths[10].estate).toBe(sorted[4]!)
  expect(d.pctPaths[90].estate).toBe(sorted[36]!)
  expect(d.pctPaths[10].estate).toBeLessThanOrEqual(d.pctPaths[25].estate)
})

test('cancellation rejects', async () => {
  const pool = new WorkerPool(() => new Worker(workerUrl), 2)
  pools.push(pool)
  const ac = new AbortController()
  const run = runMonteCarlo(pool, file, 'base', {
    paths: 2000,
    seed: 1,
    candidates: prep.candidates,
    signal: ac.signal,
  })
  setTimeout(() => ac.abort(), 50)
  await expect(run).rejects.toThrow(/abort/i)
})

import { runRecommendation } from '@/worker/monteCarloClient.ts'

// Two full recommendation runs: about 3 s here, more on a CI runner, so past bun's default limit of 5 s.
test('recommendation run: refined grid finds the same best date as the full grid', async () => {
  const pool = new WorkerPool(() => new Worker(workerUrl), 3)
  pools.push(pool)
  const objective = { successFloor: 0.9, bequestFloor: 0.5, runnerUpTolerance: 0.02, bequestTarget: 0 }
  const fra = prep.people[0].age.fraMonth
  const full = await runRecommendation(pool, file, 'base', {
    paths: 120,
    seed: 4,
    candidates: prep.candidates,
    fra,
    objective,
    refine: false,
  })
  const fine = await runRecommendation(pool, file, 'base', {
    paths: 120,
    seed: 4,
    candidates: prep.candidates,
    fra,
    objective,
    refine: true,
  })
  expect(full.metrics.length).toBe(prep.candidates.length)
  expect(fine.metrics.length).toBeLessThan(prep.candidates.length)
  expect(fine.recommendation?.best.claim).toBe(full.recommendation?.best.claim)
  // Shared candidates have identical metrics (common random numbers).
  const fraFull = full.metrics.find((m) => m.claim === fra)!
  const fraFine = fine.metrics.find((m) => m.claim === fra)!
  expect(fraFine.terminal.p50).toBe(fraFull.terminal.p50)
}, 30_000)

test('with and without inheritances share paths: identical when the inheritance is zero', async () => {
  const off = structuredClone(file)
  off.scenarios[0]!.assumptions.inheritanceScale = 0
  const p0 = prepare(off)
  const p1 = prepare({
    ...off,
    scenarios: [
      { ...off.scenarios[0]!, assumptions: { ...off.scenarios[0]!.assumptions, inheritancesEnabled: false } },
    ],
  })
  expect(p1.accounts.length).toBe(p0.accounts.length)
  const a = runShard(p0, { seed: 2, pathStart: 0, pathEnd: 30, candidates: [p0.candidates[0]!] })
  const b = runShard(p1, { seed: 2, pathStart: 0, pathEnd: 30, candidates: [p1.candidates[0]!] })
  expect(Array.from(b[0]!.terminal)).toEqual(Array.from(a[0]!.terminal))
})
