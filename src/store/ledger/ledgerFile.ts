import { createId } from '@paralleldrive/cuid2'
import { acctCtgIdEquity } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { accountCreationEventSchema } from '@/ledger/accounts/Account.ts'
import { acctIdNetWorth, netWorthAccountName } from '@/ledger/accounts/NetWorthAccount.ts'
import { nameSchema } from '@/ledger/core/Name.ts'
import { genOrigId, type OrigId } from '@/ledger/origins/OrigId.ts'
import { originCreationEventSchema } from '@/ledger/origins/Origin.ts'
import { ActionLog } from '@/store/actionLog/ActionLog.ts'
import { AesGcmCodec } from '@/store/actionLog/encryption/AesGcmCodec.ts'
import { generateNodeId, safeKdfParams } from '@/store/actionLog/encryption/crypto.ts'
import { setUpEncryption, unlockWithPassword, unlockWithRecoveryKey } from '@/store/actionLog/encryption/keys.ts'
import type { PayloadCodec } from '@/store/actionLog/encryption/PayloadCodec.ts'
import { PlaintextCodec } from '@/store/actionLog/encryption/PlaintextCodec.ts'
import { getMetaValue, metaTableExists, setMetaValue } from '@/store/actionLog/meta.ts'
import {
  hasPendingMigrations,
  latestKnownVersion,
  readSchemaVersion,
  runMigrations,
} from '@/store/actionLog/migrations/runMigrations.ts'
import type { DbDriver } from '@/store/driver/DbDriver.ts'
import { LedgerStore } from '@/store/ledger/LedgerStore.ts'
import { MaterializedStore } from '@/store/materialized/MaterializedStore.ts'

// Creating and opening a ledger file, from Checquery's db.ts without the file system or the server: the caller
// passes the file's database (the OPFS working copy in the app, bun:sqlite in tests) and a fresh in-memory database
// for the materialized store [NFR-ARCH-9, NFR-ARCH-10].

export interface OpenedLedger {
  store: LedgerStore
  /** The origin stamped on every change made in this session [FR-LED-4]; null when opened read-only. */
  origId: OrigId | null
  fileId: string
  encrypted: boolean
  /** The payload codec (holding the file key), reusable to reopen a fresh snapshot without the password. */
  codec: PayloadCodec
  /** A new file's recovery key, to show once [FR-STO-5]; null otherwise. */
  recoveryWords: string[] | null
}

export type LedgerFileErrorCode =
  | 'not-a-ledger-file'
  | 'wrong-password'
  | 'wrong-recovery-key'
  | 'password-required'
  | 'unsupported-version'
  | 'migration-required'

export class LedgerFileError extends Error {
  readonly code: LedgerFileErrorCode

  constructor(code: LedgerFileErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

/**
 * Finds or creates the origin for a device/user name [FR-LED-4], reusing an existing origin with the same name
 * rather than minting one per session.
 */
export async function bootstrapOrigin(store: LedgerStore, deviceName: string): Promise<OrigId> {
  const name = nameSchema.parse(deviceName)
  const existing = await store.svcs.origins.findOriginsAll()
  const match = existing.find((origin) => origin.name === name && origin.ipAddress === undefined)
  if (match) return match.id
  const created = await store.svcs.origins.createOrigin(originCreationEventSchema.parse({ id: genOrigId(), name }))
  return created!.id
}

/** Seeds Net Worth, the one EQUITY account, in a new file (an existing file's comes back through replay). */
async function bootstrapNetWorthAccount(store: LedgerStore, origId: OrigId): Promise<void> {
  await store.svcs.accounts.createAccount(
    accountCreationEventSchema.parse({
      id: acctIdNetWorth,
      origId,
      parentCtgId: acctCtgIdEquity,
      acctType: 'EQUITY',
      name: netWorthAccountName,
      isPrimary: false,
      role: 'net-worth',
    }),
  )
}

/**
 * Settings for a connection that writes a ledger file. `secure_delete` zeroes freed content, so deleted or rewritten
 * data (plaintext replaced by ciphertext, an old key wrapping) doesn't survive in free pages of the saved file; the
 * temporary database VACUUM needs stays in memory rather than in the OPFS pool.
 */
export function prepareFileConnection(db: DbDriver): void {
  db.exec('PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY')
}

/**
 * Initializes an empty database as a new ledger file: tables, metadata, encryption [FR-STO-5] (on unless `password`
 * is undefined), the session's origin and the Net Worth account.
 */
export async function createLedgerFile(
  db: DbDriver,
  memory: DbDriver,
  opts: { password: string | undefined; deviceName: string; fileId?: string },
): Promise<OpenedLedger> {
  if (opts.password !== undefined && opts.password.length === 0) {
    throw new LedgerFileError('password-required', 'A password is required.')
  }
  prepareFileConnection(db)
  runMigrations(db)
  const fileId = opts.fileId ?? createId()
  const nodeId = generateNodeId()
  setMetaValue(db, 'file_id', fileId)
  setMetaValue(db, 'created_at', new Date().toISOString())
  setMetaValue(db, 'node_id', nodeId)

  let codec: PayloadCodec
  let recoveryWords: string[] | null = null
  if (opts.password !== undefined) {
    const { key, words } = await setUpEncryption(db, opts.password)
    codec = new AesGcmCodec(key)
    recoveryWords = words
  } else {
    codec = new PlaintextCodec()
    setMetaValue(db, 'encrypted', 'false')
  }

  const actionLog = await ActionLog.open(db, codec, nodeId)
  const store = await LedgerStore.open(actionLog, new MaterializedStore(memory))
  const origId = await bootstrapOrigin(store, opts.deviceName)
  await bootstrapNetWorthAccount(store, origId)
  return { store, origId, fileId, encrypted: opts.password !== undefined, codec, recoveryWords }
}

/** Facts about a file readable before its password: is it a ledger, is it encrypted, does it need migrating. */
export interface LedgerFileInfo {
  fileId: string
  encrypted: boolean
  schemaVersion: number
  needsMigration: boolean
  /** The writer's lease: the device that has (or last had) the file open for editing [FR-STO-4, FR-STO-11]. */
  lease: Lease | null
}

/**
 * The writer's lease [FR-STO-11, D: OQ-STO-8]: which device edits the file, refreshed by a heartbeat. Kept in the
 * file's metadata (the `open_by` row, readable before the password), outside the change log. Only the device named in
 * a lease that isn't released writes the file.
 */
export interface Lease {
  deviceId: string
  deviceName: string
  /** The heartbeat's counter: another device judges staleness by when it last saw this change, by its own clock. */
  beat: number
  /** The last heartbeat, ms since the epoch, by the holder's clock (shown, never compared across devices). */
  at: number
  /** The holder's last input, ms since the epoch (by its clock). */
  activeAt: number
  /** The holder has given the file up (idle, or closed it): another device may take it. */
  released: boolean
}

/** Reads the lease. An older build's open-by marker (`deviceId`, `deviceName`, `at`) reads as a held lease. */
export function readLease(db: DbDriver): Lease | null {
  const value = getMetaValue(db, 'open_by')
  if (!value) return null
  try {
    const p = JSON.parse(value) as Partial<Lease>
    if (typeof p.deviceId !== 'string' || typeof p.at !== 'number') return null
    return {
      deviceId: p.deviceId,
      deviceName: typeof p.deviceName === 'string' ? p.deviceName : 'Another device',
      beat: typeof p.beat === 'number' ? p.beat : 0,
      at: p.at,
      activeAt: typeof p.activeAt === 'number' ? p.activeAt : p.at,
      released: p.released === true,
    }
  } catch {
    return null
  }
}

/** Records (or with null, clears) the lease. Not a change: content_version is untouched. */
export function writeLease(db: DbDriver, lease: Lease | null): void {
  setMetaValue(db, 'open_by', lease ? JSON.stringify(lease) : '')
}

export function inspectLedgerFile(db: DbDriver): LedgerFileInfo {
  // A .plens file is a SQLite database from anywhere: its schema's functions aren't trusted, and it must hold no
  // triggers or views (the app makes none), which could run SQL of the file's choosing [code review 2026-12-15, S6].
  db.exec('PRAGMA trusted_schema = OFF')
  if (db.get(`SELECT name FROM sqlite_master WHERE type IN ('trigger', 'view') LIMIT 1`) !== null) {
    throw new LedgerFileError(
      'not-a-ledger-file',
      'This file holds database triggers or views that ProvisionLens doesn’t make, so it won’t be opened.',
    )
  }
  const fileId = metaTableExists(db) ? getMetaValue(db, 'file_id') : null
  if (!fileId || !getMetaValue(db, 'node_id')) {
    throw new LedgerFileError('not-a-ledger-file', 'This is not a ProvisionLens file (missing metadata).')
  }
  const schemaVersion = readSchemaVersion(db)
  if (schemaVersion > latestKnownVersion) {
    throw new LedgerFileError(
      'unsupported-version',
      'This file was created by a newer version of ProvisionLens. Please update the app.',
    )
  }
  // Files from before Checquery's "encrypted" flag were always encrypted [FR-STO-7].
  return {
    fileId,
    encrypted: getMetaValue(db, 'encrypted') !== 'false',
    schemaVersion,
    needsMigration: hasPendingMigrations(db),
    lease: readLease(db),
  }
}

function checkCryptoMaterial(db: DbDriver): void {
  for (const key of ['kdf_salt', 'kdf_params', 'verify_iv', 'verify_ciphertext']) {
    if (!getMetaValue(db, key)) {
      throw new LedgerFileError('not-a-ledger-file', 'This file is missing its encryption metadata.')
    }
  }
  let params: unknown = null
  try {
    params = JSON.parse(getMetaValue(db, 'kdf_params')!)
  } catch {}
  if (!safeKdfParams(params)) {
    throw new LedgerFileError('not-a-ledger-file', 'This file’s encryption settings are outside the safe range.')
  }
}

export interface OpenLedgerOptions {
  password: string | undefined
  deviceName: string
  allowMigration: boolean
  /** Opens without writing anything: no migration, no origin (a second tab's snapshot, FR-STO-4). */
  readOnly?: boolean
  /** A codec from an earlier open of the same file, instead of the password. */
  codec?: PayloadCodec
  /** The recovery key's words, instead of the password [FR-STO-5]. */
  recoveryWords?: string
}

/**
 * Opens an existing ledger file: checks it, verifies the password, migrates it (only
 * with `allowMigration`, since a migrated file can't be opened by an older build [FR-STO-7]), replays the log into
 * the materialized store and records the session's origin.
 */
export async function openLedgerFile(db: DbDriver, memory: DbDriver, opts: OpenLedgerOptions): Promise<OpenedLedger> {
  if (!opts.readOnly) prepareFileConnection(db)
  const info = inspectLedgerFile(db)
  if (info.needsMigration && (!opts.allowMigration || opts.readOnly)) {
    throw new LedgerFileError('migration-required', 'This file needs to be upgraded before it can be opened.')
  }
  let codec: PayloadCodec
  if (opts.codec) {
    codec = opts.codec
  } else if (info.encrypted) {
    checkCryptoMaterial(db)
    if (opts.recoveryWords !== undefined) {
      const key = await unlockWithRecoveryKey(db, opts.recoveryWords)
      if (!key) throw new LedgerFileError('wrong-recovery-key', 'That recovery key is not right for this file.')
      codec = new AesGcmCodec(key)
    } else {
      const key = await unlockWithPassword(db, opts.password ?? '')
      if (!key) throw new LedgerFileError('wrong-password', 'Incorrect password.')
      codec = new AesGcmCodec(key)
    }
  } else {
    codec = new PlaintextCodec()
  }
  const nodeId = getMetaValue(db, 'node_id')!
  const actionLog = opts.readOnly ? new ActionLog(db, codec, nodeId) : await ActionLog.open(db, codec, nodeId)
  const store = await LedgerStore.open(actionLog, new MaterializedStore(memory))
  const origId = opts.readOnly ? null : await bootstrapOrigin(store, opts.deviceName)
  return { store, origId, fileId: info.fileId, encrypted: info.encrypted, codec, recoveryWords: null }
}
