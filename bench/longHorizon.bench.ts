// P5.9, re-measured in P8.7: long-horizon timing [NFR-SIM-3]. A 25-year-old couple's plan runs from the base date to
// age 100: 75 simulated years, with the working years from the work model (wages, saving from pay with a match, an
// IRA, a student loan, and the allocation waterfall) until each retires. Targets: a deterministic recompute ≤ 100 ms, a 500-path preview ≤ 2 s, a 5,000-path run ≤ 10 s.
// Monte Carlo runs on the worker pool (7 workers on the 8-core development PC), so the pool times are the
// single-thread times divided by 7, as in bench/monteCarlo.bench.ts.
// Usage: bun bench/longHorizon.bench.ts
import { prepare } from '../src/engine/model/prepare.ts'
import { runDeterministic } from '../src/engine/sim/deterministic.ts'
import { runShard } from '../src/engine/sim/monteCarlo.ts'
import { EngineHousehold } from '../src/schema/model.ts'

const WORKERS = 7

const file = EngineHousehold.parse({
  schemaVersion: 4,
  household: {
    people: {
      person1: {
        birthDate: '2002-03-15',
        sex: 'female',
        ss: { status: 'not_claiming' },
        earningsRecord: [2022, 2023, 2024, 2025].map((year, i) => ({ year, amount: 38_000 + 4_000 * i })),
      },
      person2: {
        birthDate: '2001-11-02',
        sex: 'male',
        ss: { status: 'not_claiming' },
        earningsRecord: [2022, 2023, 2024, 2025].map((year, i) => ({ year, amount: 45_000 + 3_000 * i })),
      },
    },
    dependents: [{ name: 'Planned', birthDate: '2030-06-01' }],
  },
  scenarios: [
    {
      id: 'base',
      name: 'Base',
      work: {
        person1: {
          salary: 55_000,
          retireAt: '2067-04',
          contributions: [{ account: 'k401', percent: 0.05, match: [{ rate: 1, upTo: 0.04 }] }],
        },
        person2: {
          salary: 62_000,
          retireAt: '2066-12',
          contributions: [{ account: 'roth', amount: 4_000 }],
        },
      },
      debts: [
        { label: 'Student loan', kind: 'federal-student', balance: 28_000, asOf: '2026-12', rate: 0.055, payment: 310 },
      ],
      accounts: [
        { id: 'k401', type: 'traditional_401k', owner: 'person1', balance: 15_000, currentEmployer: true },
        { id: 'roth', type: 'roth_ira', owner: 'person2', balance: 8_000 },
        { type: 'taxable', balance: 5_000 },
        { type: 'cash', balance: 12_000, targetMonths: 3 },
      ],
      expenses: {
        items: [
          { label: 'Living', annual: 70_000, start: '2027-01', perPerson: true },
          { label: 'Childcare', annual: 12_000, start: '2030-06', end: '2035-08' },
        ],
      },
      simulation: { paths: 5000, maxAge: 100 },
    },
  ],
})

const prep = prepare(file)
const years = prep.endYear - prep.baseYear + 1
const claim = prep.candidates[0]!

// Deterministic recompute: the median of several runs (the first warms the JIT).
const det: number[] = []
for (let i = 0; i < 21; i++) {
  const t = performance.now()
  runDeterministic(prep, claim)
  det.push(performance.now() - t)
}
det.sort((a, b) => a - b)

const time = (paths: number) => {
  const t = performance.now()
  runShard(prep, { seed: 1, pathStart: 0, pathEnd: paths, candidates: prep.candidates })
  return performance.now() - t
}
time(50) // warm up
const preview = time(500)
const full = time(5000)

console.log(
  JSON.stringify(
    {
      years,
      candidates: prep.candidates.length,
      claimants: prep.claimants,
      deterministicMs: Number(det[10]!.toFixed(1)),
      preview500: { singleThreadMs: Math.round(preview), poolSeconds: Number((preview / WORKERS / 1000).toFixed(2)) },
      full5000: { singleThreadMs: Math.round(full), poolSeconds: Number((full / WORKERS / 1000).toFixed(2)) },
      targets: { deterministicMs: 100, previewSeconds: 2, fullSeconds: 10 },
    },
    null,
    1,
  ),
)
