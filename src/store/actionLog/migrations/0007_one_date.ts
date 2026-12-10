import type { PayloadCodec } from '@/store/actionLog/encryption/PayloadCodec.ts'
import type { DbDriver } from '@/store/driver/DbDriver.ts'

/**
 * One transaction date [FR-LED-1, D: OQ-LED-10]: every create-transaction and update-transaction payload gets `date`
 * in place of Checquery's `postDate` and `clearedDate`. A transaction's date is the later of its posted date and its
 * cleared date (when set). The register and balance assertions ordered and summed by the cleared date when there was
 * one, and the store clamped a cleared date up to the posted date, so the later date is exactly the date they used:
 * register order, balances and assertion statuses don't change. Reports and budget actuals, which used the posted
 * date, move for a transaction that cleared in a later month.
 *
 * An update is a patch that may carry only one of the two dates, so the log is read in HLC order, keeping each live
 * transaction's dates. Every rewritten payload is re-encrypted under a fresh IV, with all rows updated in one
 * transaction, so a failure leaves the log as it was. Frozen, like every migration: it doesn't use the live domain
 * schemas. Also marks the file as needing a build that knows the one date, so an older build refuses it.
 */

type Payload = Record<string, unknown>

export type TxnDates = { postDate: string; clearedDate?: string }

/** The later of the two dates (ISO dates compare as text). */
const later = (d: TxnDates): string => (d.clearedDate && d.clearedDate > d.postDate ? d.clearedDate : d.postDate)

/**
 * One transaction action's payload with `date` in place of `postDate` and `clearedDate`, or null when it needs no
 * change. `state` holds each live transaction's dates so far; call it on the actions in HLC order.
 */
export function oneDatePayload(
  actionType: string,
  payload: Payload,
  state: Map<string, TxnDates>,
  where: string,
): Payload | null {
  const id = payload.id as string
  if (actionType === 'delete-transaction') {
    state.delete(id)
    return null
  }
  if (actionType !== 'create-transaction' && actionType !== 'update-transaction') return null
  const { postDate, clearedDate, ...rest } = payload
  if (postDate === undefined && clearedDate === undefined) {
    if (actionType === 'create-transaction' && typeof payload.date !== 'string') throw new Error(`${where}: no date`)
    return null // an update that doesn't touch the dates, or an action already migrated
  }
  if (actionType === 'create-transaction') {
    const first = postDate ?? clearedDate
    if (typeof first !== 'string') throw new Error(`${where}: no date`)
    const dates: TxnDates = { postDate: first }
    if (typeof clearedDate === 'string') dates.clearedDate = clearedDate
    state.set(id, dates)
    return { ...rest, date: later(dates) }
  }
  const before = state.get(id)
  if (!before) throw new Error(`${where}: an update to a transaction the log hasn't created`)
  const after: TxnDates = { postDate: typeof postDate === 'string' ? postDate : before.postDate }
  // null clears the cleared date; undefined keeps it.
  const cleared = clearedDate === undefined ? before.clearedDate : clearedDate === null ? undefined : clearedDate
  if (typeof cleared === 'string') after.clearedDate = cleared
  state.set(id, after)
  return later(after) === later(before) ? rest : { ...rest, date: later(after) }
}

const actionTypes = ['create-transaction', 'update-transaction', 'delete-transaction']

type Row = { id: string; action_type: string; hlc: string; iv: string; encrypted_payload: string }

/** Rewrites the rows; `inTransaction` runs the final sync step (the row updates) in the caller's transaction. */
export async function up(db: DbDriver, codec: PayloadCodec, inTransaction: (apply: () => void) => void): Promise<void> {
  const rows = db.all<Row>(
    `SELECT id, action_type, hlc, iv, encrypted_payload FROM actions
     WHERE action_type IN (${actionTypes.map(() => '?').join(', ')}) ORDER BY hlc`,
    actionTypes,
  )
  const state = new Map<string, TxnDates>()
  const updates: { id: string; iv: string; payload: string }[] = []
  for (const row of rows) {
    const where = `Action ${row.id} (hlc ${row.hlc})`
    const payload = JSON.parse(await codec.decode(row.iv, row.encrypted_payload)) as Payload
    const migrated = oneDatePayload(row.action_type, payload, state, where)
    if (migrated === null) continue
    const { iv, payload: encrypted } = await codec.encode(JSON.stringify(migrated))
    updates.push({ id: row.id, iv, payload: encrypted })
  }
  inTransaction(() => {
    for (const u of updates) {
      db.run(`UPDATE actions SET iv = ?, encrypted_payload = ? WHERE id = ?`, [u.iv, u.payload, u.id])
    }
  })
}
