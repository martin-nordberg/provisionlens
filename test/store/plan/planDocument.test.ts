import { describe, expect, test } from 'bun:test'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'
import { readContentVersion } from '@/store/actionLog/meta.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { turnEncryptionOn } from '@/store/ledger/encryptionSettings.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { PlanDocumentError, readPlan, writePlan } from '@/store/plan/planDocument.ts'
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
