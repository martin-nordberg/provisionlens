import { describe, expect, test } from 'bun:test'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'
import { readContentVersion } from '@/store/actionLog/meta.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { turnEncryptionOn } from '@/store/ledger/encryptionSettings.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import {
  deletePlan,
  HISTORY_EVERY_MS,
  HISTORY_KEPT,
  listPlanHistory,
  PlanDocumentError,
  readPlan,
  restorePlanVersion,
  writePlan,
} from '@/store/plan/planDocument.ts'
import { asPlanDocument } from '../../planFixture.ts'

const emptyFacts = {
  asOf: '2026-12-31',
  accounts: [],
  balances: new Map(),
  lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
  yearToDate: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
  budget: null,
  nextBudget: null,
}

// FR-STO-8, D: OQ-STO-6: the planning document in the .plens file, round-tripped; P15.13: only the current schema
// version is read.

const fixture = async (name: string) => Bun.file(new URL(`../../fixtures/${name}`, import.meta.url)).text()
const engineFixture = async () => {
  const r = parseHouseholdYaml(await fixture('full.yaml'))
  if (!r.ok) throw new Error('fixture')
  return r.value
}
const household = async () => asPlanDocument(await engineFixture())
const newFile = (password?: string) =>
  createLedgerFile(openBunDriver(), openBunDriver(), { password, deviceName: 'Test' })

describe('planning document', () => {
  test('a new file has no plan; a written plan reads back the same, and counts as a change', async () => {
    const f = await newFile()
    expect(await readPlan(f.store.actionLog.driver, f.codec)).toBeNull()
    const before = readContentVersion(f.store.actionLog.driver)
    const doc = await household()
    await writePlan(f.store.actionLog.driver, f.codec, doc)
    expect(readContentVersion(f.store.actionLog.driver)).toBe(before + 1)
    const back = await readPlan(f.store.actionLog.driver, f.codec)
    expect(back).toEqual({ doc })
  })

  test('it is encrypted with the file, and survives turning encryption on', async () => {
    const enc = await newFile('correct horse')
    const doc = await household()
    await writePlan(enc.store.actionLog.driver, enc.codec, doc)
    const stored = enc.store.actionLog.driver.get<{ payload: string }>('SELECT payload FROM plan_document')!
    expect(stored.payload).not.toContain('"person1"')
    expect((await readPlan(enc.store.actionLog.driver, enc.codec))!.doc).toEqual(doc)

    const plain = await newFile()
    const db = plain.store.actionLog.driver
    await writePlan(db, plain.codec, doc)
    const { codec } = await turnEncryptionOn(db, plain.store, plain.codec, 'pw')
    expect(db.get<{ payload: string }>('SELECT payload FROM plan_document')!.payload).not.toContain('"person1"')
    expect((await readPlan(db, codec))!.doc).toEqual(doc)
  })

  test('older, newer and invalid plans are refused with a message', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    await expect(writePlan(db, f.codec, { schemaVersion: 4 })).rejects.toBeInstanceOf(PlanDocumentError)
    await writePlan(db, f.codec, await household())
    db.run('UPDATE plan_document SET schema_version = 99')
    await expect(readPlan(db, f.codec)).rejects.toThrow(/newer version/)
    // The migrations from older versions were retired (P15.13): an older plan is refused, as a newer one is.
    db.run('UPDATE plan_document SET schema_version = 10')
    await expect(readPlan(db, f.codec)).rejects.toThrow(/older version of the app \(schema 10\)/)
  })

  /** Stores `raw` as a plan of an older schema version. */
  const storeOld = async (f: Awaited<ReturnType<typeof newFile>>, raw: object, version: number) => {
    const db = f.store.actionLog.driver
    await writePlan(db, f.codec, await household())
    const { iv, payload } = await f.codec.encode(JSON.stringify({ ...raw, schemaVersion: version }))
    db.run('UPDATE plan_document SET schema_version = ?, iv = ?, payload = ?', [version, iv, payload])
  }

  // P17.1, P19.2: schemas 11 and 12 differ from 13 only by `ledgerAccounts`; without 'linked' they read as they are.
  test('a schema 11 or 12 plan reads as schema 13, upgraded', async () => {
    for (const version of [11, 12]) {
      const f = await newFile()
      const doc = await household()
      await storeOld(f, { ...doc, scenarios: doc.scenarios.map((s) => ({ ...s, ledgerAccounts: 'all' })) }, version)
      expect(await readPlan(f.store.actionLog.driver, f.codec)).toEqual({ doc, upgraded: true, notes: [] })
    }
  })

  test('a linked-only scenario is upgraded with the ledger: the accounts it didn’t list are left out', async () => {
    const f = await newFile()
    const doc = await household()
    await storeOld(f, { ...doc, scenarios: doc.scenarios.map((s) => ({ ...s, ledgerAccounts: 'linked' })) }, 12)
    const db = f.store.actionLog.driver
    await expect(readPlan(db, f.codec)).rejects.toThrow(/without its ledger/)
    const facts = {
      ...emptyFacts,
      accounts: [
        { id: 'acctroth', name: 'Old Roth', acctType: 'ASSET', role: 'roth-ira', roleAttrs: { owner: 'person1' } },
      ],
    } as never
    let asked = ''
    const read = await readPlan(db, f.codec, async (baseDate) => {
      asked = baseDate
      return facts
    })
    expect(asked).toBe(doc.household.baseDate)
    expect(read!.upgraded).toBe(true)
    expect(read!.notes).toEqual(doc.scenarios.map((s) => `${s.name}: Old Roth`))
    const entry = read!.doc.scenarios[0]!.accounts.at(-1)!
    expect(entry).toMatchObject({ type: 'roth_ira', ledgerAcctId: 'acctroth', included: false })
  })
})

// D3 (code review 2026-12-15): the plan is one row, so a mistaken edit found the next day was recoverable only from a
// whole-file backup. Earlier versions are kept in the file and can be restored.
describe('plan history', () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 16, 9, 0) + minutes * 60_000)
  const named = async (name: string) => {
    const doc = await household()
    return {
      ...doc,
      household: { ...doc.household, people: { ...doc.household.people } },
      scenarios: doc.scenarios.map((s) => ({ ...s, name })),
    }
  }

  test('keeps the version a write replaces, at most once per 15 minutes of editing', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    await writePlan(db, f.codec, await named('First'), { now: at(0) })
    expect(listPlanHistory(db)).toEqual([])
    await writePlan(db, f.codec, await named('Second'), { now: at(1) })
    await writePlan(db, f.codec, await named('Third'), { now: at(2) })
    expect(listPlanHistory(db).map((v) => v.savedAt)).toEqual([at(0).toISOString()])
    await writePlan(db, f.codec, await named('Fourth'), { now: at(2 + HISTORY_EVERY_MS / 60_000) })
    expect(listPlanHistory(db).map((v) => v.savedAt)).toEqual([at(2).toISOString(), at(0).toISOString()])
  })

  test('restoring a version keeps the current one, so it can be undone', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    await writePlan(db, f.codec, await named('Before the mistake'), { now: at(0) })
    await writePlan(db, f.codec, await named('The mistake'), { now: at(1) })
    const [kept] = listPlanHistory(db)
    const before = readContentVersion(db)
    await restorePlanVersion(db, f.codec, kept!.id)
    expect(readContentVersion(db)).toBe(before + 1)
    expect((await readPlan(db, f.codec))!.doc.scenarios[0]!.name).toBe('Before the mistake')
    const undo = listPlanHistory(db)[0]!
    await restorePlanVersion(db, f.codec, undo.id)
    expect((await readPlan(db, f.codec))!.doc.scenarios[0]!.name).toBe('The mistake')
    await expect(restorePlanVersion(db, f.codec, 999)).rejects.toThrow(/no longer kept/)
  })

  test('keeps the newest 30, and a deleted plan', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    const doc = await household()
    for (let i = 0; i <= HISTORY_KEPT + 3; i++) await writePlan(db, f.codec, doc, { keep: 'always', now: at(i) })
    expect(listPlanHistory(db)).toHaveLength(HISTORY_KEPT)
    expect(listPlanHistory(db)[0]!.savedAt).toBe(at(HISTORY_KEPT + 2).toISOString())
    deletePlan(db)
    expect(listPlanHistory(db)[0]!.savedAt).toBe(at(HISTORY_KEPT + 3).toISOString())
  })

  test('is encrypted with the file, and re-encoded when encryption is turned on', async () => {
    const plain = await newFile()
    const db = plain.store.actionLog.driver
    await writePlan(db, plain.codec, await named('Plain'), { now: at(0) })
    await writePlan(db, plain.codec, await named('Plainer'), { now: at(1) })
    const { codec } = await turnEncryptionOn(db, plain.store, plain.codec, 'pw')
    const rows = db.all<{ payload: string }>('SELECT payload FROM plan_history')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.payload).not.toContain('Plain')
    await restorePlanVersion(db, codec, listPlanHistory(db)[0]!.id)
    expect((await readPlan(db, codec))!.doc.scenarios[0]!.name).toBe('Plain')
  })
})
