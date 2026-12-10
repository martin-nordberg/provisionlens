import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { genAcctCtgId } from '@/ledger/accountCategories/AcctCtgId.ts'
import { acctCtgIdAssets, acctCtgIdExpenses } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { genAcctId } from '@/ledger/accounts/AcctId.ts'
import { genAsrtId } from '@/ledger/balanceAssertions/AsrtId.ts'
import { ActionLog } from '@/store/actionLog/ActionLog.ts'
import { AesGcmCodec } from '@/store/actionLog/encryption/AesGcmCodec.ts'
import { unlockWithPassword } from '@/store/actionLog/encryption/keys.ts'
import { getMetaValue, setMetaValue } from '@/store/actionLog/meta.ts'
import { oneDatePayload, type TxnDates } from '@/store/actionLog/migrations/0007_one_date.ts'
import { readSchemaVersion, runAllMigrations } from '@/store/actionLog/migrations/runMigrations.ts'
import { openBunDriver, openBunDriverFromBytes } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile, openLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'
import { collect } from '../inMemory.ts'

// FR-LED-1, FR-STO-7, D: OQ-LED-10: migration 0007 gives every transaction one date, the later of its posted date
// and its cleared date (when set), which is the date the register and balance assertions already used.

/** Runs actions through oneDatePayload in order, as the migration does. */
function migrate(actions: [string, Record<string, unknown>][]): (Record<string, unknown> | null)[] {
  const state = new Map<string, TxnDates>()
  return actions.map(([type, payload], i) => oneDatePayload(type, payload, state, `Action ${i}`))
}

describe('oneDatePayload', () => {
  test('a create takes the later of its dates; other fields stay', () => {
    expect(
      migrate([
        ['create-transaction', { id: 'a', postDate: '2026-01-05', description: 'Only posted', code: '1' }],
        ['create-transaction', { id: 'b', postDate: '2026-01-28', clearedDate: '2026-02-03', description: 'Check' }],
        ['create-transaction', { id: 'c', postDate: '2026-01-20', clearedDate: '2026-01-18', description: 'Old' }],
      ]),
    ).toEqual([
      { id: 'a', date: '2026-01-05', description: 'Only posted', code: '1' },
      { id: 'b', date: '2026-02-03', description: 'Check' },
      // From before the posted-before-cleared rule: the store clamped the cleared date up, so the posted date wins.
      { id: 'c', date: '2026-01-20', description: 'Old' },
    ])
  })

  test('updates follow the transaction’s dates so far, writing a date only when the later one moves', () => {
    expect(
      migrate([
        ['create-transaction', { id: 't', postDate: '2026-01-10', description: 'x' }],
        ['update-transaction', { id: 't', clearedDate: '2026-01-12' }],
        ['update-transaction', { id: 't', clearedDate: null }],
        ['update-transaction', { id: 't', postDate: '2026-01-15', clearedDate: '2026-01-20' }],
        ['update-transaction', { id: 't', postDate: '2026-01-25' }],
        ['update-transaction', { id: 't', postDate: '2026-01-16', description: 'y' }],
        ['update-transaction', { id: 't', description: 'z' }],
      ]),
    ).toEqual([
      { id: 't', date: '2026-01-10', description: 'x' },
      { id: 't', date: '2026-01-12' },
      { id: 't', date: '2026-01-10' }, // the cleared date removed: back to the posted date
      { id: 't', date: '2026-01-20' },
      { id: 't', date: '2026-01-25' }, // the posted date moved past the cleared date
      { id: 't', date: '2026-01-20', description: 'y' }, // and back: the cleared date is the later again
      null, // no dates: nothing to change
    ])
  })

  test('a patch that leaves the later date alone loses its date fields and gains no date', () => {
    expect(
      migrate([
        ['create-transaction', { id: 't', postDate: '2026-01-08', clearedDate: '2026-01-09', description: 'x' }],
        ['update-transaction', { id: 't', postDate: '2026-01-02', description: 'y' }],
      ])[1],
    ).toEqual({ id: 't', description: 'y' })
  })

  test('a delete forgets the transaction, and a re-create (an undo) starts it again', () => {
    expect(
      migrate([
        ['create-transaction', { id: 't', postDate: '2026-01-25', description: 'x' }],
        ['delete-transaction', { id: 't' }],
        ['create-transaction', { id: 't', postDate: '2026-01-25', clearedDate: '2026-01-26', description: 'x' }],
        ['update-transaction', { id: 't', postDate: '2026-01-27' }],
      ]),
    ).toEqual([
      { id: 't', date: '2026-01-25', description: 'x' },
      null,
      { id: 't', date: '2026-01-26', description: 'x' },
      { id: 't', date: '2026-01-27' },
    ])
  })

  test('leaves other actions and migrated payloads alone, and names a broken action', () => {
    expect(
      migrate([
        ['create-account', { id: 'a', postDate: 'not a transaction' }],
        ['create-transaction', { id: 't', date: '2026-01-05' }],
        ['update-transaction', { id: 't', date: '2026-01-06' }],
      ]),
    ).toEqual([null, null, null])
    expect(() => migrate([['create-transaction', { id: 't', description: 'no date' }]])).toThrow('Action 0: no date')
    expect(() => migrate([['update-transaction', { id: 't', postDate: '2026-01-05' }]])).toThrow(
      "Action 0: an update to a transaction the log hasn't created",
    )
  })
})

const dir = new URL('../../../fixtures/checquery/', import.meta.url).pathname
const reference = JSON.parse(readFileSync(`${dir}small.reference.json`, 'utf8')) as {
  password: string
  plaintexts: Record<string, string>
}

describe('migrating a Checquery-written log', () => {
  test('every transaction keeps its posted date (it has no cleared dates) as its one date', async () => {
    const db = openBunDriverFromBytes(readFileSync(`${dir}small.checquery`))
    const codec = new AesGcmCodec((await unlockWithPassword(db, reference.password))!)
    await runAllMigrations(db, codec)
    expect(readSchemaVersion(db)).toBe(7)
    const log = new ActionLog(db, codec, getMetaValue(db, 'node_id') ?? 'X')
    let checked = 0
    for (const action of await collect(log.readActions())) {
      const payload = action.payload as Record<string, unknown>
      expect('postDate' in payload || 'clearedDate' in payload).toBe(false)
      const original = JSON.parse(reference.plaintexts[action.id] ?? 'null') as Record<string, unknown>
      if (action.actionType === 'create-transaction') {
        expect(payload.date).toBe(original.postDate)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(20)
  })
})

describe('a whole log, migrated and replayed', () => {
  test('the register order, dates, balances and balance checks are as they were', async () => {
    const db = openBunDriver()
    const opened = await createLedgerFile(db, openBunDriver(), { password: undefined, deviceName: 'Laptop' })
    const s = new LedgerSession(opened.store, opened.origId, () => {})
    const bank = genAcctCtgId()
    const food = genAcctCtgId()
    const checking = genAcctId()
    const groceries = genAcctId()
    await s.command('accountCategories', 'createAccountCategory', {
      id: bank,
      parentCtgId: acctCtgIdAssets,
      acctType: 'ASSET',
      name: 'Bank',
    })
    await s.command('accountCategories', 'createAccountCategory', {
      id: food,
      parentCtgId: acctCtgIdExpenses,
      acctType: 'EXPENSE',
      name: 'Food',
    })
    await s.command('accounts', 'createAccount', { id: checking, parentCtgId: bank, acctType: 'ASSET', name: 'Bank' })
    await s.command('accounts', 'createAccount', {
      id: groceries,
      parentCtgId: food,
      acctType: 'EXPENSE',
      name: 'Food',
    })
    // A statement on Jan 31 and one on Feb 28; the Jan 28 check clears on Feb 3, so it's on February's.
    await s.command('balanceAssertions', 'createBalanceAssertion', {
      id: genAsrtId(),
      acctId: checking,
      assertionDate: '2026-01-31',
      balance: 100000 - 1000 - 3000 - 4000 - 5000 - 6000,
    })
    await s.command('balanceAssertions', 'createBalanceAssertion', {
      id: genAsrtId(),
      acctId: checking,
      assertionDate: '2026-02-28',
      balance: 100000 - 1000 - 2000 - 3000 - 4000 - 5000 - 6000,
    })

    // Transactions as Checquery wrote them, before 0007: posted and cleared dates.
    const log = new ActionLog(db, opened.codec, getMetaValue(db, 'node_id') ?? 'X')
    const spend = (cents: number) => [
      { acctId: groceries, debit: cents, credit: 0 },
      { acctId: checking, debit: 0, credit: cents },
    ]
    const origId = opened.origId
    const old: [string, Record<string, unknown>][] = [
      [
        'create-transaction',
        {
          id: 'trxnopening00000000000000000',
          postDate: '2026-01-01',
          description: 'Opening',
          code: '',
          needsReview: false,
          entries: [
            { acctId: checking, debit: 100000, credit: 0 },
            { acctId: groceries, debit: 0, credit: 100000 },
          ],
        },
      ],
      [
        'create-transaction',
        {
          id: 'trxnposted0000000000000000000',
          postDate: '2026-01-05',
          description: 'Posted only',
          code: '',
          needsReview: false,
          entries: spend(1000),
        },
      ],
      [
        'create-transaction',
        {
          id: 'trxncheck00000000000000000000',
          postDate: '2026-01-28',
          clearedDate: '2026-02-03',
          description: 'Check',
          code: '1043',
          needsReview: false,
          entries: spend(2000),
        },
      ],
      [
        'create-transaction',
        {
          id: 'trxnedited0000000000000000000',
          postDate: '2026-01-10',
          description: 'Edited',
          code: '',
          needsReview: false,
          entries: spend(3000),
        },
      ],
      ['update-transaction', { id: 'trxnedited0000000000000000000', clearedDate: '2026-01-12' }],
      ['update-transaction', { id: 'trxnedited0000000000000000000', clearedDate: null }],
      ['update-transaction', { id: 'trxnedited0000000000000000000', postDate: '2026-01-15' }],
      [
        'create-transaction',
        {
          id: 'trxnclamped000000000000000000',
          postDate: '2026-01-20',
          clearedDate: '2026-01-18',
          description: 'Clamped',
          code: '',
          needsReview: false,
          entries: spend(4000),
        },
      ],
      [
        'create-transaction',
        {
          id: 'trxnundone0000000000000000000',
          postDate: '2026-01-25',
          description: 'Undone',
          code: '',
          needsReview: false,
          entries: spend(5000),
        },
      ],
      ['delete-transaction', { id: 'trxnundone0000000000000000000' }],
      [
        'create-transaction',
        {
          id: 'trxnundone0000000000000000000',
          postDate: '2026-01-25',
          clearedDate: '2026-01-26',
          description: 'Undone',
          code: '',
          needsReview: false,
          entries: spend(5000),
        },
      ],
      [
        'create-transaction',
        {
          id: 'trxnsameday000000000000000000',
          postDate: '2026-01-08',
          clearedDate: '2026-01-15',
          description: 'Same day',
          code: '',
          needsReview: false,
          entries: spend(6000),
        },
      ],
      ['update-transaction', { id: 'trxnsameday000000000000000000', postDate: '2026-01-02' }],
    ]
    for (const [type, payload] of old) await log.appendAction(type as never, { ...payload, origId } as never)
    setMetaValue(db, 'schema_version', '6')

    const reopened = await openLedgerFile(db, openBunDriver(), {
      password: undefined,
      deviceName: 'Laptop',
      allowMigration: true,
    })
    expect(readSchemaVersion(db)).toBe(7)
    const txns = await reopened.store.svcs.transactions.findTransactionsByAccount(checking as never)
    // Ordered by the date the register used before (the cleared date when set), ties in the order entered.
    expect(txns.map((t) => [t.description as string, t.date as string])).toEqual([
      ['Opening', '2026-01-01'],
      ['Posted only', '2026-01-05'],
      ['Edited', '2026-01-15'],
      ['Same day', '2026-01-15'],
      ['Clamped', '2026-01-20'],
      ['Undone', '2026-01-26'],
      ['Check', '2026-02-03'],
    ])
    const statuses = await reopened.store.svcs.reports.assertionStatuses()
    expect(statuses.map((a) => [a.date, a.stated - a.balance])).toEqual([
      ['2026-01-31', 0],
      ['2026-02-28', 0],
    ])
  })
})
