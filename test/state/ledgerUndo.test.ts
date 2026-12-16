import { beforeEach, describe, expect, test } from 'bun:test'
import { genAcctCtgId } from '@/ledger/accountCategories/AcctCtgId.ts'
import { acctCtgIdAssets } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { genAcctId } from '@/ledger/accounts/AcctId.ts'
import { redoLedger, runLedgerBatch, runLedgerCommand, undoLedger, useLedgerUndo } from '@/state/ledgerUndo.ts'
import { affects, StoreClient, type StorePort, setStoreClient } from '@/state/storeClient.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'
import type { StoreMessage } from '@/worker/storeProtocol.ts'

// Ledger undo and redo [FR-LED-11] through the app's client, against an in-process session that answers as the store
// worker does [test coverage review 2026-12-16, T6].

let session: LedgerSession
let port: StorePort

async function open() {
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Laptop' })
  const reply = (m: StoreMessage) => port.onmessage?.({ data: m } as MessageEvent)
  session = new LedgerSession(f.store, f.origId, (c) => reply({ kind: 'change', seq: 0, changes: [c] }))
  port = {
    onmessage: null,
    postMessage: (raw) => {
      const m = raw as { id: number; op: string; entity: string; method: string; args: unknown[]; input: unknown }
      const done = (p: Promise<unknown>) =>
        p.then(
          (result) => reply({ kind: 'result', id: m.id, ok: true, result }),
          (err: Error) =>
            reply({ kind: 'result', id: m.id, ok: false, error: { code: 'invalid-request', message: err.message } }),
        )
      if (m.op === 'query') void done(session.query(m.entity, m.method, m.args))
      else if (m.op === 'command') void done(session.command(m.entity, m.method, m.input))
      else if (m.op === 'commandBatch') void done(session.commandBatch((m as unknown as { commands: [] }).commands))
      else void done(Promise.reject(new Error(`unexpected op ${m.op}`)))
    },
  }
  setStoreClient(new StoreClient(port))
  // A new file clears the stacks, as opening one in the app does.
  port.onmessage?.({ data: { kind: 'session', state: 'open', fileId: 'f' } } as MessageEvent)
}

/** The category's name as the app lists it (a deleted item is kept in the store, marked deleted), or null. */
const name = async (id: string) =>
  ((await session.query('accountCategories', 'findAccountCategoriesAll', [])) as { id: string; name: string }[]).find(
    (c) => c.id === id,
  )?.name ?? null
const category = (id: string, n: string) => ({ id, parentCtgId: acctCtgIdAssets, acctType: 'ASSET' as const, name: n })

beforeEach(async () => {
  await open()
  useLedgerUndo.setState({ undo: [], redo: [] })
})

describe('one change at a time', () => {
  test('create, then undo removes it and redo puts it back', async () => {
    const id = genAcctCtgId()
    expect(await runLedgerCommand('accountCategories', 'createAccountCategory', category(id, 'Banks'))).toBe(true)
    expect(useLedgerUndo.getState().undo.map((e) => e.label)).toEqual(['add'])
    expect(await undoLedger()).toBe(true)
    expect(await name(id)).toBeNull()
    expect(useLedgerUndo.getState()).toMatchObject({ undo: [], redo: [{ label: 'add' }] })
    expect(await redoLedger()).toBe(true)
    expect(await name(id)).toBe('Banks')
    expect(useLedgerUndo.getState().redo).toEqual([])
  })

  test('a change restores the prior value; a delete restores the item', async () => {
    const id = genAcctCtgId()
    await runLedgerCommand('accountCategories', 'createAccountCategory', category(id, 'Banks'))
    await runLedgerCommand('accountCategories', 'patchAccountCategory', { id, name: 'Brokers' })
    expect(await name(id)).toBe('Brokers')
    await undoLedger()
    expect(await name(id)).toBe('Banks')
    await runLedgerCommand('accountCategories', 'deleteAccountCategory', { id })
    expect(await name(id)).toBeNull()
    await undoLedger()
    expect(await name(id)).toBe('Banks')
  })

  test('a new change clears redo', async () => {
    const a = genAcctCtgId()
    await runLedgerCommand('accountCategories', 'createAccountCategory', category(a, 'A'))
    await undoLedger()
    expect(useLedgerUndo.getState().redo).toHaveLength(1)
    await runLedgerCommand('accountCategories', 'createAccountCategory', category(genAcctCtgId(), 'B'))
    expect(useLedgerUndo.getState().redo).toEqual([])
    expect(await redoLedger()).toBe(false)
  })

  test('a refused change resolves false and records nothing', async () => {
    // A name is required.
    expect(await runLedgerCommand('accountCategories', 'createAccountCategory', category(genAcctCtgId(), ''))).toBe(
      false,
    )
    expect(useLedgerUndo.getState().undo).toEqual([])
    expect(await undoLedger()).toBe(false)
  })

  test('an undo that no longer applies is dropped, not retried', async () => {
    const ctg = genAcctCtgId()
    await runLedgerCommand('accountCategories', 'createAccountCategory', category(ctg, 'Banks'))
    // Something else now uses the category, so undoing its creation (deleting it) is refused.
    await session.command('accounts', 'createAccount', {
      id: genAcctId(),
      parentCtgId: ctg,
      acctType: 'ASSET',
      name: 'Checking',
    })
    expect(await undoLedger()).toBe(false)
    expect(useLedgerUndo.getState()).toEqual({ undo: [], redo: [] })
    expect(await name(ctg)).toBe('Banks')
  })
})

test('a batch is one step: undo reverses all of it, in reverse order', async () => {
  const parent = genAcctCtgId()
  const child = genAcctId()
  const ok = await runLedgerBatch(
    [
      { entity: 'accountCategories', method: 'createAccountCategory', input: category(parent, 'Banks') },
      {
        entity: 'accounts',
        method: 'createAccount',
        input: { id: child, parentCtgId: parent, acctType: 'ASSET', name: 'Checking' },
      },
    ],
    'import',
  )
  expect(ok).toBe(true)
  expect(useLedgerUndo.getState().undo.map((e) => e.label)).toEqual(['import'])
  // The account is deleted before the category it's in.
  expect(await undoLedger()).toBe(true)
  expect(
    ((await session.query('accounts', 'findAccountsAll', [])) as { id: string }[]).some((a) => a.id === child),
  ).toBe(false)
  expect(await name(parent)).toBeNull()
  expect(await runLedgerBatch([], 'nothing')).toBe(true)
  expect(useLedgerUndo.getState().undo).toEqual([])
})

test('opening or closing a file clears both stacks', async () => {
  await runLedgerCommand('accountCategories', 'createAccountCategory', category(genAcctCtgId(), 'A'))
  await runLedgerCommand('accountCategories', 'createAccountCategory', category(genAcctCtgId(), 'B'))
  await undoLedger()
  expect(useLedgerUndo.getState().undo).toHaveLength(1)
  expect(useLedgerUndo.getState().redo).toHaveLength(1)
  port.onmessage?.({ data: { kind: 'session', state: 'closed' } } as MessageEvent)
  expect(useLedgerUndo.getState()).toEqual({ undo: [], redo: [] })
})

describe('which changes refresh a query', () => {
  const change = (entity: string) => ({ kind: 'change' as const, seq: 1, changes: [{ entity, op: 'patch', id: 'x' }] })

  test('a session change refreshes everything', () => {
    expect(affects({ kind: 'session', state: 'closed' }, 'origins')).toBe(true)
  })

  test('related entities, both ways where a view reads both', () => {
    expect(affects(change('transactions') as never, 'accounts')).toBe(true)
    expect(affects(change('accounts') as never, 'transactions')).toBe(true)
    expect(affects(change('vendors') as never, 'budgetLines')).toBe(true)
    expect(affects(change('transactions') as never, 'reports')).toBe(true)
  })

  test('unrelated changes, and plan changes, don’t', () => {
    expect(affects(change('budgets') as never, 'accounts')).toBe(false)
    expect(affects(change('vendors') as never, 'origins')).toBe(false)
    expect(affects(change('plan') as never, 'reports')).toBe(false)
  })
})
