import { describe, expect, test } from 'bun:test'
import { parse as parseYaml } from 'yaml'
import { loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { CURRENT_SCHEMA_VERSION } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'
import { readContentVersion } from '@/store/actionLog/meta.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { turnEncryptionOn } from '@/store/ledger/encryptionSettings.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { PlanDocumentError, readPlan, writePlan } from '@/store/plan/planDocument.ts'
import { asPlanDocument } from '../../planFixture.ts'

// FR-STO-8, D: OQ-STO-6: the planning document in the .plens file, round-tripped and migrated.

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
    expect(back).toEqual({ doc, migrated: false, notes: [] })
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

  test('an older plan is migrated on read', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    const v3 = parseYaml(await fixture('v3/full.yaml'))
    // Store the version 3 document as an older app would have.
    db.exec(
      'CREATE TABLE plan_document (id INTEGER PRIMARY KEY, schema_version INTEGER, iv TEXT, payload TEXT, updated_at TEXT)',
    )
    const { iv, payload } = await f.codec.encode(JSON.stringify(v3))
    db.run('INSERT INTO plan_document VALUES (1, 3, ?, ?, ?)', [iv, payload, '2026-01-01'])
    // From version 4 on, migrations read the file's ledger [P15.2].
    const r = (await readPlan(db, f.codec, (baseDate) => loadLedgerFacts(f.store.svcs, baseDate)))!
    expect(r.migrated).toBe(true)
    expect(r.doc.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(r.doc.household.people.person2?.ss.status).toBe('claiming')
    const now = await household()
    expect(r.doc.scenarios).toEqual(now.scenarios)
  })

  test('a plan that needs the ledger to migrate is refused without it', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    const v4 = { ...(await engineFixture()), schemaVersion: 4 }
    db.exec(
      'CREATE TABLE plan_document (id INTEGER PRIMARY KEY, schema_version INTEGER, iv TEXT, payload TEXT, updated_at TEXT)',
    )
    const { iv, payload } = await f.codec.encode(JSON.stringify(v4))
    db.run('INSERT INTO plan_document VALUES (1, 4, ?, ?, ?)', [iv, payload, '2026-01-01'])
    await expect(readPlan(db, f.codec)).rejects.toThrow(/can't be upgraded/)
    expect((await readPlan(db, f.codec, (d) => loadLedgerFacts(f.store.svcs, d)))!.doc.schemaVersion).toBe(
      CURRENT_SCHEMA_VERSION,
    )
  })

  test('newer and invalid plans are refused with a message', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    await expect(writePlan(db, f.codec, { schemaVersion: 4 })).rejects.toBeInstanceOf(PlanDocumentError)
    await writePlan(db, f.codec, await household())
    db.run('UPDATE plan_document SET schema_version = 99')
    await expect(readPlan(db, f.codec)).rejects.toThrow(/newer version/)
  })
})
