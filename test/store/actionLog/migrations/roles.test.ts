import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { ActionLog } from '@/store/actionLog/ActionLog.ts'
import { AesGcmCodec } from '@/store/actionLog/encryption/AesGcmCodec.ts'
import { unlockWithPassword } from '@/store/actionLog/encryption/keys.ts'
import { getMetaValue } from '@/store/actionLog/meta.ts'
import { rolePayload } from '@/store/actionLog/migrations/0005_roles.ts'
import { readSchemaVersion, runAllMigrations } from '@/store/actionLog/migrations/runMigrations.ts'
import { openBunDriverFromBytes } from '@/store/driver/bunSqlite.ts'
import { collect } from '../inMemory.ts'

// FR-ROLE-1, D: OQ-ROLE-10: migration 0005 gives every existing account its type's generic role.

const dir = new URL('../../../fixtures/checquery/', import.meta.url).pathname
const { password } = JSON.parse(readFileSync(`${dir}small.reference.json`, 'utf8')) as { password: string }

describe('migration 0005 (roles)', () => {
  test('adds the generic role for the type, Net Worth’s fixed role, and leaves payloads with a role alone', () => {
    expect(rolePayload({ id: 'acctx', acctType: 'EXPENSE' }, 'x')).toEqual({
      id: 'acctx',
      acctType: 'EXPENSE',
      role: 'other-expense',
      roleAttrs: {},
    })
    expect(rolePayload({ id: 'acctnetworth0000000000000000', acctType: 'EQUITY' }, 'x')?.role).toBe('net-worth')
    expect(rolePayload({ id: 'acctx', acctType: 'ASSET', role: 'checking' }, 'x')).toBeNull()
    expect(() => rolePayload({ id: 'acctx', acctType: 'BOGUS' }, 'Action 7')).toThrow('Action 7')
  })

  test('every account in a Checquery-written file gets a role; nothing else changes; running twice is harmless', async () => {
    const db = openBunDriverFromBytes(readFileSync(`${dir}small.checquery`))
    const key = await unlockWithPassword(db, password)
    const codec = new AesGcmCodec(key!)
    await runAllMigrations(db, codec)
    expect(readSchemaVersion(db)).toBe(5)
    const log = new ActionLog(db, codec, getMetaValue(db, 'node_id') ?? 'X')
    const actions = (await collect(log.readActions())) as { actionType: string; payload: Record<string, unknown> }[]
    const created = actions.filter((a) => a.actionType === 'create-account')
    expect(created.length).toBeGreaterThan(5)
    for (const a of created) expect(typeof a.payload.role).toBe('string')
    expect(actions.filter((a) => a.actionType !== 'create-account').some((a) => 'role' in a.payload)).toBe(false)
    const ivs = db.all<{ iv: string }>('SELECT iv FROM actions ORDER BY id')
    await runAllMigrations(db, codec)
    expect(db.all<{ iv: string }>('SELECT iv FROM actions ORDER BY id')).toEqual(ivs)
  })
})
