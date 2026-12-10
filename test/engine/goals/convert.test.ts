import { describe, expect, test } from 'bun:test'
import { convertToGoals } from '@/engine/goals/convert.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { candidateMetrics } from '@/engine/recommend/metrics.ts'
import { recommend } from '@/engine/recommend/recommend.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { runShard } from '@/engine/sim/monteCarlo.ts'
import type { EngineHousehold } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// P9.12 [FR-GOAL-40, D: OQ-BLD-32, NFR-TEST-8]: ssmodel's one-time expenses and home sale plan become goals, and the
// full fixture's golden results are unchanged.

const round = (x: unknown): unknown =>
  typeof x === 'number'
    ? Math.round(x * 100) / 100
    : Array.isArray(x)
      ? x.map(round)
      : x && typeof x === 'object'
        ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)]))
        : x

/** Results without the goal fields the conversion adds (the goal outcomes themselves). */
const strip = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(strip)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.entries(x)
            .filter(([k]) => k !== 'goals')
            .map(([k, v]) => [k, strip(v)]),
        )
      : x

const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
if (!r.ok) throw new Error('fixture')
const original = r.value
const converted: EngineHousehold = {
  ...original,
  scenarios: original.scenarios.map((s) => convertToGoals(s).scenario),
}

describe('converting ssmodel’s one-time expenses', () => {
  test('each one-time line becomes a goal paid when it falls due', () => {
    const s = converted.scenarios[0]!
    expect(convertToGoals(original.scenarios[0]!).converted).toEqual(['Roof + kitchen'])
    expect(s.expenses.items.some((e) => e.oneTime)).toBe(false)
    expect(s.goals).toHaveLength(1)
    expect(s.goals[0]).toMatchObject({
      kind: 'home-project',
      name: 'Roof + kitchen',
      amount: 60_000,
      date: '2028-06',
      index: 'inflation',
      importance: 'must',
      spending: 'need',
      funding: [],
    })
    expect(convertToGoals(s).converted).toEqual([])
  })

  test('golden: the deterministic path is unchanged', async () => {
    const prep = prepare(converted)
    const run = runDeterministic(prep, prep.people[0].age.fraMonth)
    expect(run.summary.goals!.paidInFull[0]).toBe(1)
    const json = `${JSON.stringify(round(strip({ summary: run.summary, rows: run.rows })), null, 1)}\n`
    expect(json).toBe(await Bun.file(new URL('../../fixtures/golden/full-fra.json', import.meta.url)).text())
  })

  test('golden: Monte Carlo (200 paths) is unchanged', async () => {
    const prep = prepare(converted)
    const samples = runShard(prep, { seed: 20270101, pathStart: 0, pathEnd: 200, candidates: prep.candidates })
    const metrics = samples.map(candidateMetrics)
    const rec = recommend(metrics, { ...prep.scenario.objective, bequestTarget: prep.scenario.expenses.bequestTarget })
    const json = `${JSON.stringify(round({ recommendation: rec?.best.claim, runnerUp: rec?.runnerUp, metrics }), null, 1)}\n`
    expect(json).toBe(await Bun.file(new URL('../../fixtures/golden/full-mc-200.json', import.meta.url)).text())
  }, 60_000)

  test('a planned home sale becomes a downsizing goal that presents the sale plan as it is', () => {
    const s = original.scenarios[0]!
    const home = s.home!
    const planned: typeof s = { ...s, home: { ...home, sale: { ...home.sale, mode: 'planned', date: '2040-06' } } }
    const c = convertToGoals(planned)
    expect(c.converted).toEqual(['Roof + kitchen', 'the home sale plan'])
    const g = c.scenario.goals.find((x) => x.kind === 'downsizing')!
    expect(g.downsize!.useSalePlan).toBe(true)
    // The sale plan is untouched, so the results are the same as before converting.
    const f = (sc: typeof planned): EngineHousehold => ({ ...original, scenarios: [sc] })
    const a = prepare(f(planned))
    const b = prepare(f(c.scenario))
    expect(strip(runDeterministic(b, b.people[0].age.fraMonth).summary)).toEqual(
      strip(runDeterministic(a, a.people[0].age.fraMonth).summary),
    )
  })
})
