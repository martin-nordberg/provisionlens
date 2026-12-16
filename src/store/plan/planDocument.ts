import type { PayloadCodec } from '@/store/actionLog/encryption/PayloadCodec.ts'
import { bumpContentVersion } from '@/store/actionLog/meta.ts'
import type { DbDriver } from '@/store/driver/DbDriver.ts'
import { leaveOutUnlisted } from '../../engine/model/leaveOutUnlisted.ts'
import type { LedgerFacts } from '../../engine/model/ledgerFacts.ts'
import { CURRENT_SCHEMA_VERSION, PlanDocument } from '../../schema/model.ts'

// The planning document [FR-STO-8, D: OQ-STO-6]: the household's long-range plan (people, dependents, scenarios,
// assumptions) as one versioned JSON document in a table of the .plens file, beside the ledger's change log. It is
// encoded with the file's payload codec, so it is encrypted when the file is. Reads validate with Zod; writes validate
// before storing. The ledger's entities are referred to by ID. Only the current schema version is read: a plan from an
// older or a newer version of the app is refused with a message (the migrations from older versions were retired in
// P15.13, once every file was current). The one upgrade since, from schema 11 or 12 to 13 (P19.2), reads the ledger:
// a scenario that took only its listed accounts gets the others marked left out.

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

function tableExists(db: DbDriver, name: string): boolean {
  return db.get(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]) !== null
}

function planTableExists(db: DbDriver): boolean {
  return tableExists(db, 'plan_document')
}

// Plan history [code review 2026-12-15, D3]: the ledger keeps every change, but the plan is one row. Before a write
// replaces it, the version being replaced is kept, at most once per HISTORY_EVERY_MS of editing (and always before a
// restore), the newest HISTORY_KEPT of them, encoded like the plan.

/** At most one kept version per this much editing. */
export const HISTORY_EVERY_MS = 15 * 60 * 1000
/** Versions kept. */
export const HISTORY_KEPT = 30

function createPlanHistoryTable(db: DbDriver): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_history (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      schema_version INTEGER NOT NULL,
      iv             TEXT NOT NULL,
      payload        TEXT NOT NULL,
      saved_at       TEXT NOT NULL,
      kept_at        TEXT NOT NULL
    )
  `)
}

/** Keeps the stored plan in the history before it's replaced: if `always`, or the last was kept long enough ago. */
function keepPrevious(db: DbDriver, now: Date, always: boolean): void {
  if (!planTableExists(db)) return
  const row = db.get<Row & { updated_at: string }>(
    `SELECT schema_version, iv, payload, updated_at FROM plan_document WHERE id = 1`,
  )
  if (!row) return
  createPlanHistoryTable(db)
  if (!always) {
    const last = db.get<{ kept_at: string }>(`SELECT kept_at FROM plan_history ORDER BY id DESC LIMIT 1`)
    if (last && now.getTime() - Date.parse(last.kept_at) < HISTORY_EVERY_MS) return
  }
  db.run(`INSERT INTO plan_history (schema_version, iv, payload, saved_at, kept_at) VALUES (?, ?, ?, ?, ?)`, [
    row.schema_version,
    row.iv,
    row.payload,
    row.updated_at,
    now.toISOString(),
  ])
  db.run(`DELETE FROM plan_history WHERE id NOT IN (SELECT id FROM plan_history ORDER BY id DESC LIMIT ?)`, [
    HISTORY_KEPT,
  ])
}

export type PlanVersion = { id: number; savedAt: string }

/** The kept versions of the plan, newest first. */
export function listPlanHistory(db: DbDriver): PlanVersion[] {
  if (!tableExists(db, 'plan_history')) return []
  return db
    .all<{ id: number; saved_at: string }>(`SELECT id, saved_at FROM plan_history ORDER BY id DESC`)
    .map((r) => ({ id: r.id, savedAt: r.saved_at }))
}

/** Restores a kept version as the plan, keeping the current one first so the restore can be undone the same way. */
export async function restorePlanVersion(db: DbDriver, codec: PayloadCodec, id: number): Promise<PlanDocument> {
  const row = tableExists(db, 'plan_history')
    ? db.get<Row>(`SELECT schema_version, iv, payload FROM plan_history WHERE id = ?`, [id])
    : null
  if (!row) throw new PlanDocumentError('That version of the plan is no longer kept.')
  if (row.schema_version !== CURRENT_SCHEMA_VERSION) {
    throw new PlanDocumentError(
      'That version of the plan was saved by another version of the app and can’t be restored.',
    )
  }
  const doc = validate(JSON.parse(await codec.decode(row.iv, row.payload)))
  return writePlan(db, codec, doc, { keep: 'always' })
}

type Row = { schema_version: number; iv: string; payload: string }

export type StoredPlan = {
  doc: PlanDocument
  /** Read from an older schema version: saving writes the current one. */
  upgraded?: boolean
  /** What the upgrade did, for the user. */
  notes?: string[]
}

/** The ledger's facts for a base date, for the upgrade that needs them. */
export type FactsLoader = (baseDate: string) => Promise<LedgerFacts>

/** The oldest schema this version upgrades: 11 and 12 differ from 13 only by `ledgerAccounts` (P17.1, P19.2). */
const OLDEST_UPGRADED = 11

/** The stored plan as written, before validating: its schema version and its JSON. */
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
  if (row.schema_version < OLDEST_UPGRADED) {
    throw new PlanDocumentError(
      `The plan was saved by an older version of the app (schema ${row.schema_version}), which this version can’t ` +
        `upgrade: it reads schema ${CURRENT_SCHEMA_VERSION} only.`,
    )
  }
  try {
    return { version: row.schema_version, raw: JSON.parse(await codec.decode(row.iv, row.payload)) }
  } catch (err) {
    throw new PlanDocumentError(`The plan can't be read: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function validate(raw: unknown): PlanDocument {
  const parsed = PlanDocument.safeParse(raw)
  if (!parsed.success) {
    const first = parsed.error.issues[0]!
    throw new PlanDocumentError(`The plan is not valid at ${first.path.join('.') || 'its top'}: ${first.message}`)
  }
  return parsed.data
}

/**
 * The file's plan, validated; null when the file has none yet. A plan of schema 11 or 12 is upgraded (P19.2), with
 * the ledger's facts from `loadFacts` when a scenario took only its listed accounts.
 */
export async function readPlan(db: DbDriver, codec: PayloadCodec, loadFacts?: FactsLoader): Promise<StoredPlan | null> {
  const stored = await readRawPlan(db, codec)
  if (!stored) return null
  if (stored.version === CURRENT_SCHEMA_VERSION) return { doc: validate(stored.raw) }
  const raw = stored.raw as { scenarios?: { id?: unknown; ledgerAccounts?: unknown }[] }
  const linked = new Set((raw.scenarios ?? []).filter((s) => s.ledgerAccounts === 'linked').map((s) => s.id))
  // Validating drops `ledgerAccounts`, which schema 13 doesn't have.
  const doc = validate({ ...(stored.raw as object), schemaVersion: CURRENT_SCHEMA_VERSION })
  const notes: string[] = []
  if (linked.size > 0) {
    if (!loadFacts) throw new PlanDocumentError('The plan can’t be upgraded without its ledger.')
    const facts = await loadFacts(doc.household.baseDate)
    for (const s of doc.scenarios) {
      if (!linked.has(s.id)) continue
      const names = leaveOutUnlisted(s, facts)
      if (names.length > 0) notes.push(`${s.name}: ${names.join(', ')}`)
    }
  }
  return { doc: validate(doc), upgraded: true, notes }
}

/**
 * Validates and stores the plan, replacing any earlier one; a change to the file (FR-STO-3). The version it replaces
 * goes into the plan history, at most once per HISTORY_EVERY_MS unless `keep` is 'always'.
 */
export async function writePlan(
  db: DbDriver,
  codec: PayloadCodec,
  doc: unknown,
  opts: { keep?: 'throttled' | 'always'; now?: Date } = {},
): Promise<PlanDocument> {
  const parsed = PlanDocument.safeParse(doc)
  if (!parsed.success) {
    const first = parsed.error.issues[0]!
    throw new PlanDocumentError(`The plan is not valid at ${first.path.join('.') || 'its top'}: ${first.message}`)
  }
  const { iv, payload } = await codec.encode(JSON.stringify(parsed.data))
  const now = opts.now ?? new Date()
  keepPrevious(db, now, opts.keep === 'always')
  createPlanTable(db)
  db.run(
    `INSERT INTO plan_document (id, schema_version, iv, payload, updated_at) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET schema_version = excluded.schema_version, iv = excluded.iv,
       payload = excluded.payload, updated_at = excluded.updated_at`,
    [parsed.data.schemaVersion, iv, payload, now.toISOString()],
  )
  bumpContentVersion(db)
  return parsed.data
}

/** Removes the plan (the file keeps its ledger), keeping it in the plan history. */
export function deletePlan(db: DbDriver): void {
  if (!planTableExists(db)) return
  keepPrevious(db, new Date(), true)
  db.run(`DELETE FROM plan_document WHERE id = 1`)
  bumpContentVersion(db)
}

/** Re-encodes the stored plan and its history when the file's encryption changes (encryptionSettings.ts). */
export async function rewritePlanPayload(db: DbDriver, from: PayloadCodec, to: PayloadCodec): Promise<void> {
  if (planTableExists(db)) {
    const row = db.get<Row>(`SELECT schema_version, iv, payload FROM plan_document WHERE id = 1`)
    if (row) {
      const { iv, payload } = await to.encode(await from.decode(row.iv, row.payload))
      db.run(`UPDATE plan_document SET iv = ?, payload = ? WHERE id = 1`, [iv, payload])
    }
  }
  if (!tableExists(db, 'plan_history')) return
  for (const h of db.all<Row & { id: number }>(`SELECT id, iv, payload FROM plan_history`)) {
    const { iv, payload } = await to.encode(await from.decode(h.iv, h.payload))
    db.run(`UPDATE plan_history SET iv = ?, payload = ? WHERE id = ?`, [iv, payload, h.id])
  }
}
