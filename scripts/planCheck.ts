// Dev CLI [P15.2, docs/unification.md "Checking results don't move"]: checks that upgrading a .plens file's plan
// leaves its results alone. It opens the file in memory (nothing is written, to the file or anywhere else), migrates
// the plan as the app would, and compares the plan before and after: each scenario's deterministic year table at full
// retirement age, and the recommended claiming date. It prints the migration notes, then each scenario's verdict.
// Removed with the migrations in P15.13.
//
// Usage: bun scripts/planCheck.ts <file.plens> [--table]
//   The password is asked for (or taken from PLENS_PASSWORD) when the file is encrypted.
//   --table prints each scenario's year table after the upgrade, even when nothing changed.
import { formatYM } from '../src/engine/core/dates.ts'
import { assemblePlan } from '../src/engine/model/assemble.ts'
import { loadLedgerFacts } from '../src/engine/model/ledgerFacts.ts'
import {
  legacyAssembleV4,
  legacyAssembleV5,
  legacyAssembleV6,
  legacyAssembleV7,
  legacyAssembleV8,
  legacyAssembleV9,
  legacyAssembleV10,
} from '../src/engine/model/legacyAssemble.ts'
import { prepare } from '../src/engine/model/prepare.ts'
import { describeClaim, fraKey } from '../src/engine/recommend/claims.ts'
import { runDeterministic } from '../src/engine/sim/deterministic.ts'
import type { YearRow } from '../src/engine/sim/path.ts'
import { migrate } from '../src/schema/migrations.ts'
import { CURRENT_SCHEMA_VERSION, type EngineHousehold, PlanDocument } from '../src/schema/model.ts'
import { openBunDriver, openBunDriverFromBytes } from '../src/store/driver/bunSqlite.ts'
import { inspectLedgerFile, openLedgerFile } from '../src/store/ledger/ledgerFile.ts'
import { baseDateOf, readPlan, readRawPlan } from '../src/store/plan/planDocument.ts'
import { runRecommendation } from '../src/worker/monteCarloClient.ts'
import { WorkerPool } from '../src/worker/pool.ts'

const args = process.argv.slice(2)
const path = args.find((a) => !a.startsWith('--'))
const showTable = args.includes('--table')
if (!path) throw new Error('usage: bun scripts/planCheck.ts <file.plens> [--table]')

/** Reads a line from the terminal without echoing it. */
async function askPassword(question: string): Promise<string> {
  if (process.env.PLENS_PASSWORD !== undefined) return process.env.PLENS_PASSWORD
  process.stdout.write(question)
  const stdin = process.stdin
  stdin.setRawMode?.(true)
  stdin.resume()
  let out = ''
  for await (const chunk of stdin) {
    for (const ch of String(chunk)) {
      if (ch === '\r' || ch === '\n') {
        stdin.setRawMode?.(false)
        stdin.pause()
        process.stdout.write('\n')
        return out
      }
      if (ch === '\u0003') process.exit(130) // Ctrl+C
      if (ch === '\u007f') out = out.slice(0, -1)
      else out += ch
    }
  }
  return out
}

// ---- open the file in memory ----
const db = openBunDriverFromBytes(new Uint8Array(await Bun.file(path).arrayBuffer()))
const info = inspectLedgerFile(db)
const password = info.encrypted ? await askPassword('Password: ') : undefined
const opened = await openLedgerFile(db, openBunDriver(), { password, deviceName: 'planCheck', allowMigration: true })
const stored = await readRawPlan(db, opened.codec)
if (!stored) {
  console.log('The file has no plan.')
  process.exit(0)
}
const baseDate = baseDateOf(stored.raw as Record<string, unknown>)
const facts = await loadLedgerFacts(opened.store.svcs, baseDate)

// ---- before: the plan as the engine ran it at its stored version ----
function before(): EngineHousehold {
  const raw = stored!.raw as Record<string, unknown>
  if (stored!.version === CURRENT_SCHEMA_VERSION) return assemblePlan(PlanDocument.parse(raw), facts)
  if (stored!.version === 5) return legacyAssembleV5(raw, facts)
  if (stored!.version === 6) return legacyAssembleV6(raw, facts)
  if (stored!.version === 7) return legacyAssembleV7(raw, facts)
  if (stored!.version === 8) return legacyAssembleV8(raw, facts)
  if (stored!.version === 9) return legacyAssembleV9(raw, facts)
  if (stored!.version === 10) return legacyAssembleV10(raw, facts)
  if (stored!.version > 10) throw new Error(`no reference join for schema version ${stored!.version}`)
  return legacyAssembleV4(migrate(raw, stored!.version, [], undefined, 4), facts)
}

// ---- after: migrated as the app migrates it, then assembled ----
const after = (await readPlan(db, opened.codec, () => Promise.resolve(facts)))!
const beforeFile = before()
const afterFile = assemblePlan(after.doc, facts)

console.log(`${path}: plan schema ${stored.version} → ${CURRENT_SCHEMA_VERSION}; ledger facts as of ${facts.asOf}`)
if (after.notes.length === 0) console.log('No migration notes.')
else {
  console.log('Migration notes:')
  for (const n of after.notes) console.log(`  - ${n}`)
}

// ---- compare ----
const k = (n: number) => (Math.round(n / 100) / 10).toFixed(1).padStart(8)
const HEAD = ' year  ages      ssP     ssS    earn     rmd    wdrw     exp    hlth     fed   state   short  liquid'
const line = (r: YearRow) =>
  `${r.year} ${r.ages.join('/').padEnd(5)}${k(r.ss[0])}${k(r.ss[1])}${k(r.earnings)}${k(r.rmd)}${k(
    r.withdrawals.reduce((a, b) => a + b, 0),
  )}${k(r.expenses)}${k(r.healthcare)}${k(r.federalTax)}${k(r.stateTax)}${k(r.shortfall)}${k(r.liquid)}`

const workerUrl = new URL('../src/worker/engine.worker.ts', import.meta.url)
const pool = new WorkerPool(() => new Worker(workerUrl), Math.max(1, Math.min(8, navigator.hardwareConcurrency - 1)))

async function recommended(file: EngineHousehold, id: string): Promise<string> {
  const prep = prepare(file, id)
  if (prep.candidates.length === 0) return 'none (past 70)'
  const s = prep.scenario
  const r = await runRecommendation(pool, file, id, {
    paths: Math.min(1000, s.simulation.paths),
    seed: s.simulation.seed,
    candidates: prep.candidates,
    fra: fraKey(prep),
    objective: { ...s.objective, bequestTarget: s.expenses.bequestTarget },
    refine: prep.candidates.length > 12,
  })
  return r.recommendation ? describeClaim(prep, r.recommendation.best.claim) : 'none'
}

let differs = false
try {
  for (const s of afterFile.scenarios) {
    console.log(`\nScenario "${s.name}" (${s.id})`)
    const b = beforeFile.scenarios.find((x) => x.id === s.id)
    if (!b) {
      console.log('  Not in the plan before.')
      differs = true
      continue
    }
    const prepB = prepare(beforeFile, s.id)
    const prepA = prepare(afterFile, s.id)
    const rowsB = runDeterministic(prepB, fraKey(prepB)).rows ?? []
    const rowsA = runDeterministic(prepA, fraKey(prepA)).rows ?? []
    const changed = rowsA.filter((r, i) => JSON.stringify(r) !== JSON.stringify(rowsB[i]))
    const claim = formatYM(prepA.people[0].age.fraMonth)
    if (changed.length === 0 && rowsA.length === rowsB.length) {
      console.log(`  Year table at full retirement age (${claim}): identical, ${rowsA.length} years.`)
    } else {
      differs = true
      console.log(`  Year table at full retirement age (${claim}): ${changed.length} of ${rowsA.length} years differ.`)
      console.log(`       ${HEAD}`)
      for (const r of changed) {
        const old = rowsB.find((x) => x.year === r.year)
        if (old) console.log(`  was  ${line(old)}`)
        console.log(`  now  ${line(r)}`)
      }
    }
    if (showTable) {
      console.log(`  ${HEAD}`)
      for (const r of rowsA) console.log(`  ${line(r)}`)
    }
    const [recB, recA] = [await recommended(beforeFile, s.id), await recommended(afterFile, s.id)]
    if (recB === recA) console.log(`  Recommended claim: ${recA}, the same.`)
    else {
      differs = true
      console.log(`  Recommended claim: ${recB} before, ${recA} after.`)
    }
  }
} finally {
  pool.terminate()
}
console.log(differs ? '\nResults differ: see above.' : '\nNo differences.')
process.exit(differs ? 1 : 0)
