import type { SvcBundle } from '@/ledger/services/SvcBundle.ts'
import type { Lease, LedgerFileInfo } from '@/store/ledger/ledgerFile.ts'
import type { Change, CommandInputs, Entity } from '@/store/ledger/session.ts'

export type { Change, Entity }

// The typed message protocol between the UI and the store worker [NFR-ARCH-8]. React code never touches SQLite: it
// sends requests and receives results, errors and change notifications. Queries and commands name a ledger service
// method (the entity's IXxxSvc); their argument and result types come from those interfaces.

type AsyncMethod = (...args: never[]) => Promise<unknown>
type MethodName<E extends Entity> = {
  [M in keyof SvcBundle[E]]: SvcBundle[E][M] extends AsyncMethod ? M : never
}[keyof SvcBundle[E]] &
  string

/** Methods that change data: create, patch and delete. Each is one change-log action. */
export type CommandMethod<E extends Entity> = {
  [K in keyof CommandInputs]: K extends `${E}.${infer M}` ? M : never
}[keyof CommandInputs]
/** Methods that only read. */
export type QueryMethod<E extends Entity> = Exclude<
  MethodName<E>,
  `create${string}` | `patch${string}` | `delete${string}`
>

type Fn<E extends Entity, M extends string> = M extends keyof SvcBundle[E] ? SvcBundle[E][M] : never
export type MethodArgs<E extends Entity, M extends string> = Fn<E, M> extends (...args: infer A) => unknown ? A : never
export type MethodResult<E extends Entity, M extends string> =
  Fn<E, M> extends (...args: never[]) => Promise<infer R> ? R : never

/** A command's input: the event without `origId` and `hlc` (the worker stamps the session's origin). */
export type CommandInput<E extends Entity, M extends CommandMethod<E>> = CommandInputs[`${E}.${M}` &
  keyof CommandInputs]

export interface OpenResult {
  fileId: string
  /** Null when read-only. */
  origId: string | null
  encrypted: boolean
  readOnly: boolean
  /** A new file's recovery key, shown once [FR-STO-5]; null when opening an existing file. */
  recoveryWords: string[] | null
}

/** The open file's encryption state, for the file settings. */
export interface EncryptionInfo {
  encrypted: boolean
  hasRecoveryKey: boolean
}

/** What `inspect` learns from a file's bytes before its password. */
export interface InspectResult extends LedgerFileInfo {
  /** The file's change counter (FR-STO-3). */
  contentVersion: number
}

/** Every request the worker accepts, with its result type. */
export interface StoreOps {
  version: { req: Record<string, never>; res: string }
  /** A new, empty file, in a new working copy. Write it to the user's file with `export`. */
  create: { req: { password: string | undefined; deviceName: string }; res: OpenResult }
  inspect: { req: { bytes: Uint8Array }; res: InspectResult }
  /**
   * The change counter of the file's working copy in this browser (null if there's none). Ask while holding the
   * file's Web Lock: a working copy still locked then belongs to a tab that just closed or crashed, so this waits a
   * few seconds for its handles to be released [FR-STO-3].
   */
  workingCopyVersion: { req: { fileId: string }; res: number | null }
  /**
   * Opens a file: `source: 'file'` copies the bytes into the working copy first; `'working-copy'` keeps the working
   * copy (recovering changes the file lacks).
   */
  open: {
    req: {
      bytes: Uint8Array
      password: string | undefined
      /** The recovery key's words, instead of the password. */
      recoveryWords?: string
      deviceName: string
      allowMigration: boolean
      source: 'file' | 'working-copy'
    }
    res: OpenResult
  }
  /**
   * Opens a snapshot read-only, in memory, without touching OPFS: the file is open for editing in another tab
   * (FR-STO-4). Commands are refused.
   */
  openReadOnly: { req: { bytes: Uint8Array; password: string | undefined; recoveryWords?: string }; res: OpenResult }
  /** Replaces a read-only session's snapshot with a newer one (no password needed again). */
  reload: { req: { bytes: Uint8Array }; res: null }
  /**
   * A read-only session becomes the writer [FR-STO-14]: `bytes` (the file as now on disk) replace the working copy,
   * opened with the session's key (no password again).
   */
  promote: { req: { bytes: Uint8Array; deviceName: string }; res: OpenResult }
  /**
   * The writer becomes read-only [FR-STO-13, FR-STO-15]: the working copy is closed (kept if `keepWorkingCopy`) and
   * `bytes` are opened as a read-only snapshot with the session's key.
   */
  demote: { req: { bytes: Uint8Array; keepWorkingCopy: boolean }; res: OpenResult }
  /** The open file's change counter (FR-STO-3), for the checked save [FR-STO-15]. */
  contentVersion: { req: Record<string, never>; res: number }
  /** Records (or clears) the writer's lease [FR-STO-11]. Not a change. */
  setLease: { req: { lease: Lease | null }; res: null }
  encryptionInfo: { req: Record<string, never>; res: EncryptionInfo }
  /** Rewraps the file key with a new password; the recovery key keeps working. */
  changePassword: { req: { newPassword: string }; res: null }
  /** Replaces the recovery key (the old one stops working); returns the new words to show once. */
  newRecoveryKey: { req: Record<string, never>; res: { words: string[] } }
  /** Turns encryption on (with a password; returns the new recovery key) or off (`password` undefined). */
  setEncryption: { req: { password: string | undefined }; res: { recoveryWords: string[] | null } }
  /** The whole open database, to write to the user's file. */
  export: { req: Record<string, never>; res: Uint8Array }
  /** Closes the open file. The working copy is deleted unless `keepWorkingCopy` (e.g. the last save failed). */
  close: { req: { keepWorkingCopy: boolean }; res: null }
  query: { req: { entity: Entity; method: string; args: unknown[] }; res: unknown }
  command: { req: { entity: Entity; method: string; input: unknown }; res: unknown }
  /**
   * The household's plan [FR-STO-8]: validated, or null when the file has none. A plan of schema 11 or 12 is upgraded
   * (`upgraded`, with `notes` naming the accounts it left out, P19.2); another version is refused.
   */
  planGet: { req: Record<string, never>; res: { doc: unknown; upgraded?: boolean; notes?: string[] } | null }
  /** Validates and stores the plan, replacing the old one. A change notification for `plan` follows. */
  planPut: { req: { doc: unknown }; res: null }
  /** Earlier versions of the plan, newest first: about one per 15 minutes of editing (code review 2026-12-15, D3). */
  planHistory: { req: Record<string, never>; res: { id: number; savedAt: string }[] }
  /** Restores an earlier version as the plan (keeping the current one in the history). A `plan` change follows. */
  planRestore: { req: { versionId: number }; res: null }
  /** Several creates as a unit: all are written, or none (an import, FR-IMP-5, FR-MIG-3). */
  commandBatch: { req: { commands: readonly BatchCommand[] }; res: unknown[] }
}

export type Op = keyof StoreOps

/**
 * One command of a batch: its entity, method and input must match, as for StoreClient.command [code review
 * 2026-12-15, Q3].
 */
export type BatchCommand = {
  [K in keyof CommandInputs]: K extends `${infer E}.${infer M}`
    ? { entity: E; method: M; input: CommandInputs[K] }
    : never
}[keyof CommandInputs]

/** A batch command, typed from its parts (an object literal's method would otherwise widen to string). */
export const batchCommand = <E extends Entity, M extends CommandMethod<E>>(
  entity: E,
  method: M,
  input: CommandInput<E, M>,
): BatchCommand => ({ entity, method, input }) as BatchCommand

/**
 * Commands built at run time from records (undo's inverses, chart and budget templates, samples), whose types are
 * generic: the worker validates each input against its entity's schema, so this is the one unchecked step.
 */
export const runtimeBatch = (commands: readonly { entity: string; method: string; input: unknown }[]) =>
  commands as readonly BatchCommand[]

/**
 * Requests are sent as `{ ...req, id, op }`, so a request field named `id` or `op` would be overwritten (as
 * planRestore's version id once was). This fails to compile if one is added.
 */
type ReservedFields = { [K in Op]: Extract<keyof StoreOps[K]['req'], 'id' | 'op'> extends never ? never : K }[Op]
const noReservedFields: [ReservedFields] extends [never] ? true : ReservedFields = true
void noReservedFields

export type StoreRequest<K extends Op = Op> = { id: number; op: K } & StoreOps[K]['req']

/** Why a request failed. `internal` is a bug or an unexpected condition; the rest are expected and shown to users. */
export type StoreErrorCode =
  | 'not-a-ledger-file'
  | 'wrong-password'
  | 'wrong-recovery-key'
  | 'password-required'
  | 'unsupported-version'
  | 'migration-required'
  | 'no-file-open'
  | 'file-locked'
  | 'read-only'
  | 'invalid-request'
  | 'internal'

export type StoreResponse =
  | { kind: 'result'; id: number; ok: true; result: unknown }
  | { kind: 'result'; id: number; ok: false; error: { code: StoreErrorCode; message: string } }

export type StoreNotification =
  | { kind: 'change'; seq: number; changes: Change[] }
  | { kind: 'session'; state: 'open'; fileId: string }
  | { kind: 'session'; state: 'closed' }

export type StoreMessage = StoreResponse | StoreNotification
