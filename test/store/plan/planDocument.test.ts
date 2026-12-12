import { describe, expect, test } from 'bun:test'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'
import { readContentVersion } from '@/store/actionLog/meta.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { turnEncryptionOn } from '@/store/ledger/encryptionSettings.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { PlanDocumentError, readPlan, writePlan } from '@/store/plan/planDocument.ts'
import { asPlanDocument } from '../../planFixture.ts'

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

  // P17.1: schema 12 only added the deferred annuity account to schema 11, so an 11 reads as it is.
  test('a schema 11 plan reads as schema 12', async () => {
    const f = await newFile()
    const db = f.store.actionLog.driver
    const doc = await household()
    const { iv, payload } = await f.codec.encode(JSON.stringify({ ...doc, schemaVersion: 11 }))
    await writePlan(db, f.codec, doc)
    db.run('UPDATE plan_document SET schema_version = 11, iv = ?, payload = ?', [iv, payload])
    expect((await readPlan(db, f.codec))!.doc).toEqual(doc)
  })
})
