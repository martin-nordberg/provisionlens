import { describe, expect, test } from 'bun:test'
import { assemblePlan } from '@/engine/model/assemble.ts'
import { type LedgerFacts, loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { legacyAssembleV4 } from '@/engine/model/legacyAssemble.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { MigrationNeedsLedger, migrate } from '@/schema/migrations.ts'
import { type EngineHousehold, PlanDocument } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.2 [FR-STO-3, FR-LED-6, NFR-TEST-12]: the v5 migration reads the ledger. A linked account's balance becomes the
// ledger's, or an override where the plan's differs, and the plan's results don't move: the deterministic year table
// of the migrated plan, assembled, equals the v4 plan's as the engine ran it before.

const TODAY = '2026-11-15'
type Obj = Record<string, unknown>
type Raw = Obj & { scenarios: (Obj & { accounts: Obj[] })[] }

async function sample(id: string) {
  const def = SAMPLES.find((s) => s.id === id)!
  const built = buildSample(def, TODAY)
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  await new LedgerSession(f.store, f.origId, () => {}).commandBatch(built.commands as never)
  const facts = await loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
  return { built, facts }
}

/** The plan as version 4 stored it: linked accounts took the ledger's balance with `balanceFrom: 'ledger'`. */
function asV4(plan: PlanDocument): Raw {
  const raw = structuredClone(plan) as unknown as Raw
  raw.schemaVersion = 4
  for (const s of raw.scenarios)
    s.accounts = s.accounts.map((a) => (a.ledgerAcctId ? { ...a, balanceFrom: 'ledger', balance: 0 } : a))
  return raw
}

function upgrade(raw: Raw, facts?: LedgerFacts) {
  const notes: string[] = []
  const doc = PlanDocument.parse(migrate(structuredClone(raw), 4, notes, facts))
  return { doc, notes }
}

/** Every row of the deterministic run at full retirement age, for each scenario. */
function yearTables(file: EngineHousehold) {
  return file.scenarios.map((s) => {
    const prep = prepare(file, s.id)
    return runDeterministic(prep, fraKey(prep)).rows
  })
}

describe.each(SAMPLES.map((s) => s.id))('sample %s', (id) => {
  test('migrates from v4 to the generated plan, with the same year table', async () => {
    const { built, facts } = await sample(id)
    const v4 = asV4(built.plan)
    const { doc, notes } = upgrade(v4, facts)
    expect(doc).toEqual(built.plan)
    expect(notes).toEqual([])
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV4(v4, facts)))
  }, 30_000)
})

describe('v5 migration with a ledger', () => {
  test('keeps differing balances as overrides, drops matching ones, keeps planned and orphaned accounts', async () => {
    const { built, facts } = await sample('S1')
    const v4 = asV4(built.plan)
    const accounts = v4.scenarios[0]!.accounts
    const [a, b, c] = accounts as [Obj, Obj, Obj]
    const id = (x: Obj) => x.ledgerAcctId as string
    const ledgerDollars = (x: Obj) => Math.max(0, facts.balances.get(id(x)) ?? 0) / 100
    const name = (x: Obj) => facts.accounts.find((f) => f.id === id(x))!.name
    // Entered, equal to the ledger's; entered, different; and no balanceFrom at all (the old default, entered).
    accounts[0] = { ...a, balanceFrom: 'entered', balance: ledgerDollars(a) }
    accounts[1] = { ...b, balanceFrom: 'entered', balance: 12_345 }
    accounts[2] = { ...c, balanceFrom: undefined, balance: 1_000 }
    accounts.push(
      { type: 'roth_ira', owner: 'person1', id: 'gone', ledgerAcctId: 'acct-gone', balance: 500, return: {} },
      { type: 'taxable', owner: 'joint', id: 'future', label: 'Future brokerage', balance: 777, return: {} },
    )
    const { doc, notes } = upgrade(v4, facts)
    const out = doc.scenarios[0]!.accounts
    expect(out[0]).not.toHaveProperty('override')
    expect(out[0]).not.toHaveProperty('balance')
    expect(out[1]!.override).toEqual({ balance: 12_345 })
    expect(out[1]).not.toHaveProperty('balance')
    expect(out[2]!.override).toEqual({ balance: 1_000 })
    expect(out.find((x) => x.id === 'gone')!.override).toEqual({ balance: 500 })
    expect(out.find((x) => x.id === 'future')).toMatchObject({ balance: 777 })
    expect(out.find((x) => x.id === 'future')).not.toHaveProperty('override')
    expect(out.every((x) => !('balanceFrom' in x))).toBe(true)

    expect(notes).toHaveLength(4)
    expect(notes.find((n) => n.includes(`"${name(b)}"`))).toContain('$12,345, as an override')
    expect(notes.find((n) => n.includes('"gone"'))).toContain('no longer exists')
    expect(notes.find((n) => n.includes('matched'))).toContain(`"${name(a)}"`)

    // The results don't move.
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV4(v4, facts)))
  }, 30_000)

  test('stops without the ledger', async () => {
    const { built } = await sample('S1')
    expect(() => upgrade(asV4(built.plan))).toThrow(MigrationNeedsLedger)
  })
})
