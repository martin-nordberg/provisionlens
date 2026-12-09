import { describe, expect, test } from 'bun:test'
import { assemblePlan, assembleScenario } from '@/engine/model/assemble.ts'
import { type LedgerFacts, loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { legacyAssembleV4, legacyAssembleV5 } from '@/engine/model/legacyAssemble.ts'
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

// The ledger-aware migrations [FR-STO-3, FR-STO-8, FR-LED-6, NFR-TEST-12]: link what the plan held as its own copy,
// keep any figure that differs as an override, and the plan's results don't move: the deterministic year table of the
// migrated plan, assembled, equals the old plan's as the engine ran it before.
// - v5 (P15.2): a linked account's balance becomes the ledger's, or an override.
// - v6 (P15.3): debts and the home's mortgage become their loan accounts, with differing facts as overrides.
// The reference joins here leave the budget's loan interest out of spending as v6 does (`debtsFromLoans`), so the
// tests isolate the migrations from that deliberate change (tested in toPlan.test.ts).

const TODAY = '2026-11-15'
type Obj = Record<string, unknown>
type Raw = Obj & { scenarios: (Obj & { accounts: Obj[]; debts: Obj[]; home?: Obj })[] }

async function sample(id: string) {
  const def = SAMPLES.find((s) => s.id === id)!
  const built = buildSample(def, TODAY)
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  await new LedgerSession(f.store, f.origId, () => {}).commandBatch(built.commands as never)
  const facts = await loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
  return { built, facts }
}

/** The plan as version 5 stored it: debts and the home's mortgage with their own facts, as the engine reads them. */
function asV5(plan: PlanDocument, facts: LedgerFacts): Raw {
  const raw = structuredClone(plan) as unknown as Raw
  raw.schemaVersion = 5
  raw.scenarios.forEach((s, i) => {
    const engine = assembleScenario(plan.scenarios[i]!, facts)
    s.debts = structuredClone(engine.debts) as unknown as Obj[]
    if (engine.home) s.home = structuredClone(engine.home) as unknown as Obj
  })
  return raw
}

/** The plan as version 4 stored it: linked accounts took the ledger's balance with `balanceFrom: 'ledger'`. */
function asV4(v5: Raw): Raw {
  const raw = structuredClone(v5)
  raw.schemaVersion = 4
  for (const s of raw.scenarios)
    s.accounts = s.accounts.map((a) => (a.ledgerAcctId ? { ...a, balanceFrom: 'ledger', balance: 0 } : a))
  return raw
}

function upgrade(raw: Raw, facts?: LedgerFacts) {
  const notes: string[] = []
  const doc = PlanDocument.parse(migrate(structuredClone(raw), raw.schemaVersion as number, notes, facts))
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
  test('migrates from v4 and from v5 to the generated plan, with the same year table', async () => {
    const { built, facts } = await sample(id)
    const v5 = asV5(built.plan, facts)
    const from5 = upgrade(v5, facts)
    expect(from5.doc).toEqual(built.plan)
    // Only notes that debts now come from their loan accounts: nothing differed, so nothing is overridden.
    const agreed = (notes: string[]) => notes.every((n) => n.endsWith('which agreed with the plan.'))
    expect(agreed(from5.notes)).toBe(true)
    expect(from5.notes.length).toBe(built.plan.scenarios[0]!.debts.length > 0 ? 1 : 0)
    const after = yearTables(assemblePlan(from5.doc, facts))
    expect(after).toEqual(yearTables(legacyAssembleV5(v5, facts, true)))
    const v4 = asV4(v5)
    const from4 = upgrade(v4, facts)
    expect(from4.doc).toEqual(built.plan)
    expect(from4.notes).toEqual(from5.notes)
    expect(after).toEqual(yearTables(legacyAssembleV4(v4, facts, true)))
  }, 30_000)
})

describe('v5 migration with a ledger', () => {
  test('keeps differing balances as overrides, drops matching ones, keeps planned and orphaned accounts', async () => {
    const { built, facts } = await sample('S1')
    const v4 = asV4(asV5(built.plan, facts))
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
    const upgraded = upgrade(v4, facts)
    const doc = upgraded.doc
    // The accounts' notes (the student loan's, from v6, says it now comes from its loan account).
    const notes = upgraded.notes.filter((n) => !n.endsWith('which agreed with the plan.'))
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
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV4(v4, facts, true)))
  }, 30_000)

  test('stops without the ledger', async () => {
    const { built, facts } = await sample('S1')
    expect(() => upgrade(asV4(asV5(built.plan, facts)))).toThrow(MigrationNeedsLedger)
    expect(() => upgrade(asV5(built.plan, facts))).toThrow(MigrationNeedsLedger)
  })
})

describe('v6 migration: debts and the mortgage from loan accounts', () => {
  test('a mortgage whose rate differs keeps it as an override, with its extra principal; results unchanged', async () => {
    const { built, facts } = await sample('S3')
    const v5 = asV5(built.plan, facts)
    const s = v5.scenarios[0]!
    const m = s.home!.mortgage as Obj
    s.home!.mortgage = { ...m, rate: 0.05, extraMonthly: 100 }
    s.debts.push({ label: 'Family loan', kind: 'personal', balance: 5_000, asOf: '2026-12', rate: 0, payment: 250 })
    const { doc, notes } = upgrade(v5, facts)
    const debts = doc.scenarios[0]!.debts
    const mortgage = debts.find((d) => d.id === 'mortgage')!
    expect(mortgage.ledgerAcctId).toBeDefined()
    expect(mortgage.override).toEqual({ rate: 0.05 })
    expect(mortgage.extraMonthly).toBe(100)
    expect(doc.scenarios[0]!.home).not.toHaveProperty('mortgage')
    expect(debts.find((d) => d.label === 'Family loan')).toMatchObject({ kind: 'personal', balance: 5_000 })
    expect(notes.find((n) => n.includes('"Mortgage"'))).toContain('rate 5% (the account has 4.5%)')
    expect(notes.find((n) => n.includes('Family loan'))).toContain('stays a planned debt')
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV5(v5, facts, true)))
  }, 30_000)

  test('a loan account the plan didn’t model is left out of the scenario, with a note', async () => {
    const { built, facts } = await sample('S3')
    const v5 = asV5(built.plan, facts)
    delete v5.scenarios[0]!.home!.mortgage
    const { doc, notes } = upgrade(v5, facts)
    expect(doc.scenarios[0]!.debts).toEqual([
      expect.objectContaining({ ledgerAcctId: expect.any(String), included: false }),
    ])
    expect(notes.join('\n')).toContain("wasn't in the plan, so it's left out of this scenario")
    expect(assemblePlan(doc, facts).scenarios[0]!.home!.mortgage).toBeUndefined()
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV5(v5, facts, true)))
  }, 30_000)

  test('a debt without a link is matched by kind and balance; its differing balance month is an override', async () => {
    const { built, facts } = await sample('S2')
    const v5 = asV5(built.plan, facts)
    const car = v5.scenarios[0]!.debts[0]!
    delete car.ledgerAcctId
    car.asOf = '2026-11'
    car.balance = Number(car.balance) + 410
    const { doc } = upgrade(v5, facts)
    const linked = doc.scenarios[0]!.debts[0]!
    expect(linked.ledgerAcctId).toBeDefined()
    expect(linked.override).toEqual({ balance: car.balance as number, asOf: '2026-11' })
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV5(v5, facts, true)))
  }, 30_000)
})
