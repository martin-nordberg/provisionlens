import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { parse } from 'yaml'
import { asPlanDocument } from '../e2e/plensHelpers.ts'

// NFR-ARCH-8: the app's store worker, driven through StoreClient and the typed protocol.

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#status')).toHaveText('ready')
})

test('creates an account through the protocol and sees the change notification', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { client, notifications } = window.harness.newStore()
    const opened = await client.request('create', { password: 'correct horse', deviceName: 'Laptop' })
    const ctgId = 'actgharnesscategory000000001'
    const acctId = 'acctharnessaccount0000000001'
    await client.command('accountCategories', 'createAccountCategory', {
      id: ctgId,
      parentCtgId: 'actgassets000000000000000000',
      acctType: 'ASSET',
      name: 'Bank',
    })
    await client.command('accounts', 'createAccount', {
      id: acctId,
      parentCtgId: ctgId,
      acctType: 'ASSET',
      name: 'Checking',
    })
    const accounts = await client.query('accounts', 'findAccountsAll')
    return { opened, notifications, accounts: accounts.map((a) => ({ id: a.id, name: a.name, origId: a.origId })) }
  })
  expect(result.notifications).toEqual([
    { kind: 'session', state: 'open', fileId: result.opened.fileId },
    {
      kind: 'change',
      seq: 1,
      changes: [{ entity: 'accountCategories', op: 'create', id: 'actgharnesscategory000000001' }],
    },
    { kind: 'change', seq: 2, changes: [{ entity: 'accounts', op: 'create', id: 'acctharnessaccount0000000001' }] },
  ])
  expect(result.accounts).toContainEqual({
    id: 'acctharnessaccount0000000001',
    name: 'Checking',
    origId: result.opened.origId,
  })
})

test('exported bytes reopen with the password, and errors carry codes', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { client } = window.harness.newStore()
    const noFile = await client.query('accounts', 'countAccountsAll').catch((e) => e.code)
    await client.request('create', { password: 'correct horse', deviceName: 'Laptop' })
    const bytes = await client.request('export', {})
    const info = await client.request('inspect', { bytes: bytes.slice() })
    const bad = await client
      .command('accounts', 'createAccount', {
        id: 'x',
        parentCtgId: 'y',
        acctType: 'ASSET',
        name: '',
      })
      .catch((e) => e.code)
    const wrong = await client
      .request('open', {
        bytes: bytes.slice(),
        password: 'wrong',
        deviceName: 'Laptop',
        allowMigration: false,
        source: 'file',
      })
      .catch((e) => e.code)
    await client.request('open', {
      bytes,
      password: 'correct horse',
      deviceName: 'Laptop',
      allowMigration: false,
      source: 'file',
    })
    const count = await client.query('accounts', 'countAccountsAll')
    return { noFile, info, wrong, bad, count }
  })
  expect(result).toMatchObject({
    noFile: 'no-file-open',
    info: { encrypted: true, needsMigration: false },
    wrong: 'wrong-password',
    bad: 'invalid-request',
    count: 1,
  })
})

// FR-STO-2, FR-STO-3: the working copy in OPFS survives a crashed worker and is offered when newer than the file.
test('a working copy left by a crash is detected and recovered', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const first = window.harness.newStore().client
    await first.request('create', { password: undefined, deviceName: 'Laptop' })
    const saved = await first.request('export', {})
    await first.command('accountCategories', 'createAccountCategory', {
      id: 'actgunsavedcategory000000001',
      parentCtgId: 'actgassets000000000000000000',
      acctType: 'ASSET',
      name: 'Unsaved',
    })
    first.terminate() // a crash: no close, nothing written back to the file

    const second = window.harness.newStore().client
    const info = await second.request('inspect', { bytes: saved.slice() })
    const offeredVersion = await second.request('workingCopyVersion', { fileId: info.fileId })
    await second.request('open', {
      bytes: saved.slice(),
      password: undefined,
      deviceName: 'Laptop',
      allowMigration: false,
      source: 'working-copy',
    })
    const recovered = await second.query(
      'accountCategories',
      'findAccountCategoryById',
      'actgunsavedcategory000000001' as never,
    )
    await second.request('close', { keepWorkingCopy: false })
    const afterClose = await second.request('workingCopyVersion', { fileId: info.fileId })

    // Choosing the file instead discards the working copy's changes.
    await second.request('open', {
      bytes: saved.slice(),
      password: undefined,
      deviceName: 'Laptop',
      allowMigration: false,
      source: 'file',
    })
    const fromFile = await second.query(
      'accountCategories',
      'findAccountCategoryById',
      'actgunsavedcategory000000001' as never,
    )
    return {
      offered: offeredVersion !== null && offeredVersion > info.contentVersion,
      recovered: recovered?.name,
      afterClose,
      fromFile,
    }
  })
  expect(result).toEqual({ offered: true, recovered: 'Unsaved', afterClose: null, fromFile: null })
})

// FR-STO-4: each file's working copy is exclusive to one tab; another tab can open a snapshot read-only and reload it.
test('working copies are per file and exclusive; a read-only snapshot follows by reloading', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const a = window.harness.newStore().client
    await a.request('create', { password: 'pw', deviceName: 'A' })
    const bytes = await a.request('export', {})
    const b = window.harness.newStore().client
    const other = await b.request('create', { password: undefined, deviceName: 'B' }).then(
      () => 'ok',
      (e) => e.code,
    )

    const c = window.harness.newStore().client
    const locked = await c
      .request('open', { bytes: bytes.slice(), password: 'pw', deviceName: 'C', allowMigration: false, source: 'file' })
      .catch((e) => e.code)
    const ro = await c.request('openReadOnly', { bytes: bytes.slice(), password: 'pw' })
    const refused = await c
      .command('accountCategories', 'createAccountCategory', {
        id: 'actgreadonlycategory00000001',
        parentCtgId: 'actgassets000000000000000000',
        acctType: 'ASSET',
        name: 'Nope',
      })
      .catch((e) => e.code)
    await a.command('accountCategories', 'createAccountCategory', {
      id: 'actgwritercategory0000000001',
      parentCtgId: 'actgassets000000000000000000',
      acctType: 'ASSET',
      name: 'From A',
    })
    const before = await c.query('accountCategories', 'countAccountCategoriesAll')
    await c.request('reload', { bytes: await a.request('export', {}) })
    const after = await c.query('accountCategories', 'countAccountCategoriesAll')
    return { other, locked, readOnly: ro.readOnly, origId: ro.origId, refused, before, after }
  })
  expect(result).toEqual({
    other: 'ok',
    locked: 'file-locked',
    readOnly: true,
    origId: null,
    refused: 'read-only',
    before: 0,
    after: 1,
  })
})

// Ops the app uses only through its own screens, at the protocol level [test coverage review 2026-12-16, T8].

const minimalPlan = asPlanDocument(
  parse(readFileSync(new URL('../fixtures/minimal.yaml', import.meta.url), 'utf8')) as Record<string, unknown>,
)

// FR-STO-8, D3 (code review 2026-12-15): the plan is stored, refused when invalid, kept in a history and restored.
test('the plan: put, get, refuse an invalid one, keep versions and restore one', async ({ page }) => {
  const result = await page.evaluate(async (doc) => {
    const { client, notifications } = window.harness.newStore()
    await client.request('create', { password: 'pw', deviceName: 'Laptop' })
    const empty = await client.request('planGet', {})
    const named = (baseDate: string) => ({ ...doc, household: { ...(doc.household as object), baseDate } })
    await client.request('planPut', { doc: named('2027-01') })
    await client.request('planPut', { doc: named('2027-02') })
    // Within 15 minutes of the last kept version: replaced, not kept.
    await client.request('planPut', { doc: named('2027-03') })
    const invalid = await client.request('planPut', { doc: { schemaVersion: 13 } }).catch((e) => e.code)
    const history = await client.request('planHistory', {})
    const current = (await client.request('planGet', {}))?.doc as { household: { baseDate: string } }
    await client.request('planRestore', { versionId: history[0]!.id })
    const restored = (await client.request('planGet', {}))?.doc as { household: { baseDate: string } }
    const after = await client.request('planHistory', {})
    const gone = await client.request('planRestore', { versionId: 999 }).catch((e) => e.code)
    // It survives an export and a reopen.
    const bytes = await client.request('export', {})
    await client.request('close', { keepWorkingCopy: false })
    await client.request('open', { bytes, password: 'pw', deviceName: 'Laptop', allowMigration: false, source: 'file' })
    const reopened = (await client.request('planGet', {}))?.doc as { household: { baseDate: string } }
    return {
      empty,
      invalid,
      historyLength: history.length,
      current: current.household.baseDate,
      restored: restored.household.baseDate,
      afterLength: after.length,
      gone,
      reopened: reopened.household.baseDate,
      planChanges: notifications.filter((n) => n.kind === 'change' && n.changes[0]?.entity === 'plan').length,
    }
  }, minimalPlan)
  expect(result).toEqual({
    empty: null,
    invalid: 'invalid-request',
    historyLength: 1,
    current: '2027-03',
    restored: '2027-01',
    afterLength: 2,
    gone: 'invalid-request',
    reopened: '2027-01',
    // Three puts and a restore; the refused put and the failed restore change nothing.
    planChanges: 4,
  })
})

// FR-STO-5: a new password and a new recovery key replace the old ones; encryption turns off and on.
test('password, recovery key and encryption', async ({ page }) => {
  test.setTimeout(90_000)
  const result = await page.evaluate(async () => {
    const { client } = window.harness.newStore()
    const created = await client.request('create', { password: 'old password', deviceName: 'Laptop' })
    const oldWords = created.recoveryWords!.join(' ')
    await client.request('changePassword', { newPassword: 'new password' })
    const { words } = await client.request('newRecoveryKey', {})
    const bytes = await client.request('export', {})
    const tries = async (password: string | undefined, recoveryWords?: string) => {
      const other = window.harness.newStore().client
      return other.request('openReadOnly', { bytes: bytes.slice(), password, recoveryWords }).then(
        () => 'opens',
        (e) => e.code,
      )
    }
    const opens = {
      oldPassword: await tries('old password'),
      newPassword: await tries('new password'),
      oldKey: await tries(undefined, oldWords),
      newKey: await tries(undefined, words.join(' ')),
    }
    const off = await client.request('setEncryption', { password: undefined })
    const offInfo = await client.request('encryptionInfo', {})
    const plain = await client.request('inspect', { bytes: await client.request('export', {}) })
    const on = await client.request('setEncryption', { password: 'third password' })
    const onInfo = await client.request('encryptionInfo', {})
    return {
      distinct: words.join(' ') !== oldWords,
      opens,
      off,
      offInfo,
      plain: plain.encrypted,
      on: on.recoveryWords?.length,
      onInfo,
    }
  })
  expect(result).toEqual({
    distinct: true,
    opens: { oldPassword: 'wrong-password', newPassword: 'opens', oldKey: 'wrong-recovery-key', newKey: 'opens' },
    off: { recoveryWords: null },
    offInfo: { encrypted: false, hasRecoveryKey: false },
    plain: false,
    on: 24,
    onInfo: { encrypted: true, hasRecoveryKey: true },
  })
})

// FR-STO-11: the writer's lease is in the file, readable before the password; a read-only session can't write it.
test('the lease: written by the writer, read by inspect, refused read-only', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { client, notifications } = window.harness.newStore()
    await client.request('create', { password: 'pw', deviceName: 'Laptop' })
    const lease = { deviceId: 'dev1', deviceName: 'Laptop', beat: 3, at: 1000, activeAt: 900, released: false }
    const before = await client.request('contentVersion', {})
    await client.request('setLease', { lease })
    const after = await client.request('contentVersion', {})
    const seen = (await client.request('inspect', { bytes: await client.request('export', {}) })).lease
    await client.request('setLease', { lease: null })
    const cleared = (await client.request('inspect', { bytes: await client.request('export', {}) })).lease
    const reader = window.harness.newStore().client
    await reader.request('openReadOnly', { bytes: await client.request('export', {}), password: 'pw' })
    const refused = await reader.request('setLease', { lease }).catch((e) => e.code)
    return {
      seen,
      cleared,
      refused,
      unchanged: after === before,
      changes: notifications.filter((n) => n.kind === 'change').length,
    }
  })
  expect(result).toEqual({
    seen: { deviceId: 'dev1', deviceName: 'Laptop', beat: 3, at: 1000, activeAt: 900, released: false },
    cleared: null,
    refused: 'read-only',
    // Not a change: no notification, and the content version stays.
    unchanged: true,
    changes: 0,
  })
})
