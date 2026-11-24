import type { PayloadCodec } from '@/store/actionLog/encryption/PayloadCodec.ts'
import type { DbDriver } from '@/store/driver/DbDriver.ts'

/**
 * Gives every account a role [FR-ROLE-1, D: OQ-ROLE-1]: each create-account payload without one gets its type's
 * generic role (Net Worth gets its fixed role) and no role attributes. The user then assigns real roles in the
 * role map (FR-ROLE-10). Also marks the file as needing a build that knows roles, so an older build refuses it
 * rather than choking on the new fields. Frozen, like every migration: the role ids are literals here, not the
 * live catalog.
 */

const netWorthId = 'acctnetworth0000000000000000'
const generic: Record<string, string> = {
  ASSET: 'other-asset',
  LIABILITY: 'other-liability',
  INCOME: 'other-income',
  EXPENSE: 'other-expense',
  EQUITY: 'net-worth',
}

type Payload = Record<string, unknown>

/** The payload with a role, or null when it already has one. */
export function rolePayload(payload: Payload, where: string): Payload | null {
  if ('role' in payload) return null
  const role = payload.id === netWorthId ? 'net-worth' : generic[payload.acctType as string]
  if (role === undefined) throw new Error(`${where}: unknown account type ${JSON.stringify(payload.acctType)}`)
  return { ...payload, role, roleAttrs: {} }
}

type Row = { id: string; hlc: string; iv: string; encrypted_payload: string }

export async function up(db: DbDriver, codec: PayloadCodec, inTransaction: (apply: () => void) => void): Promise<void> {
  const rows = db.all<Row>(
    `SELECT id, hlc, iv, encrypted_payload FROM actions WHERE action_type = 'create-account' ORDER BY hlc`,
  )
  const updates: { id: string; iv: string; payload: string }[] = []
  for (const row of rows) {
    const payload = JSON.parse(await codec.decode(row.iv, row.encrypted_payload)) as Payload
    const migrated = rolePayload(payload, `Action ${row.id} (hlc ${row.hlc})`)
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
