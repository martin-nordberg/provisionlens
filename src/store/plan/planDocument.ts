import type { PayloadCodec } from '@/store/actionLog/encryption/PayloadCodec.ts'
import { bumpContentVersion } from '@/store/actionLog/meta.ts'
import type { DbDriver } from '@/store/driver/DbDriver.ts'
import type { LedgerFacts } from '../../engine/model/ledgerFacts.ts'
import { MigrationNeedsLedger, migrate } from '../../schema/migrations.ts'
import { CURRENT_SCHEMA_VERSION, PlanDocument } from '../../schema/model.ts'

// The planning document [FR-STO-8, D: OQ-STO-6]: the household's long-range plan (people, dependents, scenarios,
// assumptions) as one versioned JSON document in a table of the .plens file, beside the ledger's change log. It is
// encoded with the file's payload codec, so it is encrypted when the file is. Reads migrate older versions with the
// household schema's migrations (src/schema/migrations.ts) and validate with Zod; writes validate before storing.
// The ledger's entities are referred to by ID. Migrations from version 4 on read the file's ledger [P15.2], so a read
// that migrates is given a way to load the ledger's facts for the plan's base date.

export class PlanDocumentError extends Error {}

export function createPlanTable(db: DbDriver): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_document (
      id             INTEGER PRIMARY KEY CHECK (id = 1),
      schema_version INTEGER NOT NULL,
      iv             TEXT NOT NULL,
      payload        TEXT NOT NULL,
      updated_at     TEXT NOT NULL
    )
  `)
}

function planTableExists(db: DbDriver): boolean {
  return db.get(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'plan_document'`) !== null
}

type Row = { schema_version: number; iv: string; payload: string }

export type StoredPlan = {
  doc: PlanDocument
  /** Read from an older schema version; saving writes the current one. */
  migrated: boolean
  /** Messages from migrations for the user. */
  notes: string[]
}

/** The ledger's facts for a base date, for migrations that need them. */
export type FactsLoader = (baseDate: string) => Promise<LedgerFacts>

/** The stored plan as written, before migrating or validating: its schema version and its JSON. */
export async function readRawPlan(
  db: DbDriver,
  codec: PayloadCodec,
): Promise<{ version: number; raw: unknown } | null> {
  if (!planTableExists(db)) return null
  const row = db.get<Row>(`SELECT schema_version, iv, payload FROM plan_document WHERE id = 1`)
  if (!row) return null
  if (row.schema_version > CURRENT_SCHEMA_VERSION) {
    throw new PlanDocumentError(
      `The plan was saved by a newer version of the app (schema ${row.schema_version}); update the app to open it.`,
    )
  }
  try {
    return { version: row.schema_version, raw: JSON.parse(await codec.decode(row.iv, row.payload)) }
  } catch (err) {
    throw new PlanDocumentError(`The plan can't be read: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** The file's plan, migrated and validated; null when the file has none yet. */
export async function readPlan(db: DbDriver, codec: PayloadCodec, loadFacts?: FactsLoader): Promise<StoredPlan | null> {
  const stored = await readRawPlan(db, codec)
  if (!stored) return null
  const { version } = stored
  const notes: string[] = []
  const rawDoc = stored.raw as Record<string, unknown>
  let migrated: Record<string, unknown>
  try {
    const facts = version < CURRENT_SCHEMA_VERSION && loadFacts ? await loadFacts(baseDateOf(rawDoc)) : undefined
    migrated = migrate(rawDoc, version, notes, facts)
  } catch (err) {
    if (err instanceof MigrationNeedsLedger) throw new PlanDocumentError(`The plan can't be upgraded: ${err.message}`)
    throw err
  }
  const parsed = PlanDocument.safeParse(migrated)
  if (!parsed.success) {
    const first = parsed.error.issues[0]!
    throw new PlanDocumentError(`The plan is not valid at ${first.path.join('.') || 'its top'}: ${first.message}`)
  }
  return { doc: parsed.data, migrated: version < CURRENT_SCHEMA_VERSION, notes }
}

/** Validates and stores the plan, replacing any earlier one; a change to the file (FR-STO-3). */
export async function writePlan(db: DbDriver, codec: PayloadCodec, doc: unknown): Promise<PlanDocument> {
  const parsed = PlanDocument.safeParse(doc)
  if (!parsed.success) {
    const first = parsed.error.issues[0]!
    throw new PlanDocumentError(`The plan is not valid at ${first.path.join('.') || 'its top'}: ${first.message}`)
  }
  const { iv, payload } = await codec.encode(JSON.stringify(parsed.data))
  createPlanTable(db)
  db.run(
    `INSERT INTO plan_document (id, schema_version, iv, payload, updated_at) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET schema_version = excluded.schema_version, iv = excluded.iv,
       payload = excluded.payload, updated_at = excluded.updated_at`,
    [parsed.data.schemaVersion, iv, payload, new Date().toISOString()],
  )
  bumpContentVersion(db)
  return parsed.data
}

/** A raw plan's base date, as the schema defaults it. */
export function baseDateOf(raw: Record<string, unknown>): string {
  const hh = raw.household
  const d = typeof hh === 'object' && hh !== null ? (hh as Record<string, unknown>).baseDate : undefined
  return typeof d === 'string' && /^\d{4}-\d{2}$/.test(d) ? d : '2027-01'
}

/** Removes the plan (the file keeps its ledger). */
export function deletePlan(db: DbDriver): void {
  if (!planTableExists(db)) return
  db.run(`DELETE FROM plan_document WHERE id = 1`)
  bumpContentVersion(db)
}

/** Re-encodes the stored plan when the file's encryption changes (encryptionSettings.ts). */
export async function rewritePlanPayload(db: DbDriver, from: PayloadCodec, to: PayloadCodec): Promise<void> {
  if (!planTableExists(db)) return
  const row = db.get<Row>(`SELECT schema_version, iv, payload FROM plan_document WHERE id = 1`)
  if (!row) return
  const { iv, payload } = await to.encode(await from.decode(row.iv, row.payload))
  db.run(`UPDATE plan_document SET iv = ?, payload = ? WHERE id = 1`, [iv, payload])
}
