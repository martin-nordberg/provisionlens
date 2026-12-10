import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { genBdgtId } from '@/ledger/budget/BdgtId.ts'
import { ActionLog } from '@/store/actionLog/ActionLog.ts'
import { AesGcmCodec } from '@/store/actionLog/encryption/AesGcmCodec.ts'
import { unlockWithPassword } from '@/store/actionLog/encryption/keys.ts'
import { getMetaValue } from '@/store/actionLog/meta.ts'
import { readSchemaVersion, runAllMigrations } from '@/store/actionLog/migrations/runMigrations.ts'
import { openBunDriverFromBytes } from '@/store/driver/bunSqlite.ts'
import { collect } from '../inMemory.ts'

// FR-BUD-5, FR-STO-7: migration 0006 lets the change log hold budgets and budget lines, keeping every action.

const dir = new URL('../../../fixtures/checquery/', import.meta.url).pathname
const { password } = JSON.parse(readFileSync(`${dir}small.reference.json`, 'utf8')) as { password: string }

describe('migration 0006 (budgets)', () => {
  test('rebuilds the actions table with the budget action types and keeps every action', async () => {
    const db = openBunDriverFromBytes(readFileSync(`${dir}small.checquery`))
    const codec = new AesGcmCodec((await unlockWithPassword(db, password))!)
    const before = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM actions')!.n
    await runAllMigrations(db, codec)
    expect(readSchemaVersion(db)).toBe(7)
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM actions')!.n).toBe(before)

    const log = new ActionLog(db, codec, getMetaValue(db, 'node_id') ?? 'X')
    const origId = (await collect(log.readActions())).find((a) => a.actionType === 'create-origin')!.payload as {
      id: string
    }
    const id = genBdgtId()
    await log.appendAction('create-budget', { id, origId: origId.id, year: 2027, status: 'draft', description: '' })
    const actions = await collect(log.readActions())
    expect(actions).toHaveLength(before + 1)
    expect(actions.at(-1)?.actionType).toBe('create-budget')
    expect(db.get<{ bdgt_id: string }>('SELECT bdgt_id FROM budget_actions')?.bdgt_id).toBe(id)
    // The lookup tables still reference the rebuilt table, and its hlc index is back.
    expect(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'actions_hlc_idx'`)!.n).toBe(1)
    expect(() => db.run(`INSERT INTO actions VALUES ('x', 'bogus', 'h', 'iv', 'p')`)).toThrow()
  })
})
