import { toast } from 'sonner'
import { create } from 'zustand'
import { savePendingDrafts } from '@/app/ledger/draft.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { type SampleId, sampleById } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { getStoreClient, StoreError } from '@/state/storeClient.ts'
import { Autosaver, type AutosaveStatus } from '@/store/file/autosave.ts'
import { readRollingBackup, saveRollingBackup, writeFolderBackup } from '@/store/file/backup.ts'
import { FileChannel } from '@/store/file/broadcast.ts'
import { FileFollower } from '@/store/file/follow.ts'
import { ensurePermission, pickPlensToOpen, pickPlensToSave, readBytes, writeBytes } from '@/store/file/handles.ts'
import {
  beat,
  DEFAULT_TIMINGS,
  type LeaseStatus,
  type LeaseTimings,
  LeaseWatch,
  leaseStatus,
  type Me,
  release,
  takeLease,
} from '@/store/file/lease.ts'
import { deviceId, type FileLock, lockFileWithin, tryLockFile } from '@/store/file/lock.ts'
import type { Lease } from '@/store/ledger/ledgerFile.ts'
import { lastInput, trackActivity } from './activity.ts'
import { loadFilePlan } from './planSync.ts'
import { forgetRecent, getStored, putStored, type RecentFile, rememberRecent } from './recentFiles.ts'

// The open .plens file [FR-STO-1 … FR-STO-4, FR-STO-7]: New, Open…, Close, Save a copy… and recent files, with the
// working copy in the store worker and autosave back to the user's file. One tab edits a file (Web Lock); another tab
// opens it read-only and follows the editor's changes over a BroadcastChannel. The editing device is recorded in the
// file with a heartbeat, so opening it on another device warns first. Questions for the user are posted as a
// `prompt` that PlensDialogs renders and answers.

/** How the user unlocks an encrypted file: its password, or its recovery key's words [FR-STO-5]. */
export type Unlock = { password: string } | { recoveryWords: string }

export type Prompt = { id: number } & (
  | { kind: 'new-password'; resolve: (answer: { password: string | undefined } | null) => void }
  | {
      kind: 'password'
      name: string
      error: string | null
      /** The dialog's title; "Open <name>" when omitted. */
      title?: string
      resolve: (answer: Unlock | null) => void
    }
  | { kind: 'set-password'; title: string; description: string; resolve: (password: string | null) => void }
  | { kind: 'recovery-key'; words: string[]; resolve: (done: true) => void }
  | { kind: 'confirm'; title: string; description: string; action: string; resolve: (ok: boolean) => void }
  | { kind: 'recover'; name: string; resolve: (source: 'working-copy' | 'file' | null) => void }
  | { kind: 'migrate'; name: string; resolve: (ok: boolean) => void }
)

export interface OpenPlens {
  name: string
  /** Null for a sample, which lives only in this browser until "Save a copy…" [FR-HLP-2]. */
  handle: FileSystemFileHandle | null
  /** A sample household opened to try the app: changes aren't saved [FR-HLP-2]. */
  sample?: SampleId
  fileId: string
  encrypted: boolean
  /** Open for editing in another tab or window: this one follows it and refuses edits. */
  readOnly: boolean
}

/**
 * A file shared with another computer, as this one last saw it [FR-STO-12]: who holds the lease and its status here.
 * Null while no other computer is involved (this one edits, or another tab does).
 */
export interface ShareState {
  lease: Lease | null
  status: LeaseStatus
  /** How long the lease has been unchanged, by this computer's clock, at the last check. */
  unchangedMs: number
  /** When the file on disk was last checked. */
  checkedAt: number
}

interface PlensState {
  file: OpenPlens | null
  autosave: AutosaveStatus
  prompt: Prompt | null
  share: ShareState | null
}

export const usePlensFile = create<PlensState>()(() => ({
  file: null,
  autosave: { state: 'saved', lastSavedAt: null, error: null },
  prompt: null,
  share: null,
}))

/**
 * The lease's timings [FR-STO-11, FR-STO-16]: the defaults, the idle time from settings, and URL overrides for tests
 * (`?heartbeatMs=`, `staleMs`, `followMs`, `idleMs`, `settleMs`, `activeMs`, `requestIdleMs`, `requestAnswerMs`).
 */
export function timings(): LeaseTimings {
  const idle = useSettings.getState().shareIdleMinutes
  const t: LeaseTimings = { ...DEFAULT_TIMINGS, idleMs: idle === null ? null : idle * 60_000 }
  const params = new URLSearchParams(globalThis.location?.search ?? '')
  for (const key of Object.keys(t) as (keyof LeaseTimings)[]) {
    const v = Number(params.get(key))
    if (v > 0) t[key] = v
  }
  return t
}

/** This device, as the lease names it. */
function me(): Me {
  return { deviceId: deviceId(), deviceName: deviceName() }
}

/** Everything that lives while a file is open, torn down by closePlens. */
let session: {
  autosaver: Autosaver | null
  lock: FileLock | null
  channel: FileChannel
  cleanups: (() => void)[]
  /** The writer's lease as last written [FR-STO-11]. */
  lease?: Lease
} | null = null

/** Autosave pause; `?autosaveMs=N` overrides it (e2e tests). */
function autosaveDelay(): number {
  const requested = Number(new URLSearchParams(globalThis.location?.search ?? '').get('autosaveMs'))
  return requested > 0 ? requested : 5000
}

let nextPromptId = 1

function ask<P extends Prompt>(prompt: Omit<P, 'resolve' | 'id'>): Promise<Parameters<P['resolve']>[0]> {
  return new Promise((resolve) => {
    usePlensFile.setState({
      prompt: {
        ...prompt,
        id: nextPromptId++,
        resolve: (answer: unknown) => {
          usePlensFile.setState({ prompt: null })
          resolve(answer as Parameters<P['resolve']>[0])
        },
      } as Prompt,
    })
  })
}

function deviceName(): string {
  return useSettings.getState().deviceName.trim() || 'This device'
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Starts editing the newly open file: autosave, the lease's heartbeat, and serving read-only tabs. */
async function attachWriter(
  file: Omit<OpenPlens, 'readOnly'>,
  lock: FileLock,
  channel: FileChannel,
  previous: Lease | null,
): Promise<void> {
  const client = getStoreClient()
  trackActivity()
  const autosaver = new Autosaver({
    delayMs: autosaveDelay(),
    save: async () => writeBytes(file.handle!, await client.request('export', {})),
  })
  autosaver.subscribe((autosave) => usePlensFile.setState({ autosave }))
  // The lease [FR-STO-11]: taken now, then refreshed by the heartbeat, which saves it.
  const writeLease = (lease: Lease) => {
    if (session) session.lease = lease
    return client.request('setLease', { lease })
  }
  const markOpen = () => writeLease(takeLease(me(), previous, Date.now(), lastInput()))
  const heartbeat = setInterval(() => {
    const current = session?.lease
    if (!current) return
    void writeLease(beat(current, me(), Date.now(), lastInput())).then(() => {
      autosaver.noteChange()
      return autosaver.flush()
    })
  }, timings().heartbeatMs)
  const cleanups = [
    client.subscribe((n) => {
      if (n.kind !== 'change') return
      autosaver.noteChange()
      channel.announceChange()
    }),
    channel.serveSnapshots(() => client.request('export', {})),
    () => clearInterval(heartbeat),
  ]
  session = { autosaver, lock, channel, cleanups }
  // The file is saved at once (below), so it shows as pending until then, never "Saved" before the first save.
  autosaver.noteChange()
  usePlensFile.setState({ file: { ...file, readOnly: false }, autosave: autosaver.current })
  await rememberRecent(file.handle!)
  // Record this device in the file and save, with any new, recovered or migrated content [FR-STO-4].
  await markOpen()
  await autosaver.flush()
}

/** Follows a file that another tab is editing: reload its snapshot after each announced change. */
function attachReader(file: Omit<OpenPlens, 'readOnly'>, channel: FileChannel): void {
  const client = getStoreClient()
  let timer: ReturnType<typeof setTimeout> | null = null
  let reloading = Promise.resolve()
  const refresh = () => {
    reloading = reloading.then(async () => {
      const bytes = await channel.requestSnapshot()
      if (bytes) await client.request('reload', { bytes }).catch(() => undefined)
      if (bytes) await loadFilePlan().catch(() => undefined)
    })
  }
  const cleanups = [
    channel.onChanged(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(refresh, 50)
    }),
    channel.onClosed(() => toast.info(`${file.name} was closed in the other window. Reopen it here to edit.`)),
    () => timer && clearTimeout(timer),
  ]
  session = { autosaver: null, lock: null, channel, cleanups }
  usePlensFile.setState({ file: { ...file, readOnly: true } })
}

/**
 * Follows a file another computer is editing [FR-STO-12]: checks the file on disk every few seconds, reloads it when
 * its content changes, and keeps the lease's status for the banner. It never writes the file.
 */
function attachFollower(file: Omit<OpenPlens, 'readOnly'>, channel: FileChannel, version: number, lease: Lease | null) {
  const client = getStoreClient()
  trackActivity()
  const watch = new LeaseWatch()
  let current = lease
  const share = (): ShareState => {
    const now = Date.now()
    const unchangedMs = watch.unchangedFor(now)
    return {
      lease: current,
      status: leaseStatus(current, deviceId(), unchangedMs, timings()),
      unchangedMs,
      checkedAt: now,
    }
  }
  watch.see(lease, Date.now())
  const follower = new FileFollower({
    read: () => file.handle!.getFile(),
    inspect: async (bytes) => {
      const info = await client.request('inspect', { bytes })
      return { contentVersion: info.contentVersion, lease: info.lease }
    },
    version,
    onContent: async ({ bytes }) => {
      await client.request('reload', { bytes })
      await loadFilePlan().catch(() => undefined)
    },
    onLease: (l) => {
      current = l
      watch.see(l, Date.now())
    },
    onCheck: () => usePlensFile.setState({ share: share() }),
    onError: () => undefined,
    intervalMs: timings().followMs,
  })
  follower.start()
  session = { autosaver: null, lock: null, channel, cleanups: [() => follower.stop()] }
  usePlensFile.setState({ file: { ...file, readOnly: true }, share: share() })
}

/** Closes the open file after saving it. Returns false if the user chose to keep it open. */
export async function closePlens(): Promise<boolean> {
  const { file } = usePlensFile.getState()
  if (!file || !session) return true
  // A detail form's unsaved draft goes into the file before it closes.
  await savePendingDrafts()
  if (!session) return true
  const client = getStoreClient()
  const { autosaver, lock, channel, cleanups } = session
  let saved = true
  if (autosaver) {
    // Closing gives the file up [FR-STO-13]: the lease is marked released, so another computer may take it.
    if (session.lease)
      await client.request('setLease', { lease: release(session.lease, Date.now()) }).catch(() => undefined)
    autosaver.noteChange()
    saved = await autosaver.flush()
    if (!saved) {
      const close = window.confirm(
        `${file.name} could not be saved (${usePlensFile.getState().autosave.error}). Close anyway? ` +
          'The unsaved changes stay in this browser and are offered the next time you open the file.',
      )
      if (!close) return false
    }
    if (saved) await backUp(file)
    autosaver.dispose()
    channel.announceClosed()
  }
  for (const cleanup of cleanups) cleanup()
  channel.close()
  session = null
  await client.request('close', { keepWorkingCopy: !saved })
  lock?.release()
  usePlensFile.setState({ file: null, share: null, autosave: { state: 'saved', lastSavedAt: null, error: null } })
  return true
}

/** File › New: asks for a password (or no encryption) and where to save, then creates the file. */
export async function newPlens(): Promise<void> {
  if (!(await closePlens())) return
  const answer = await ask<Extract<Prompt, { kind: 'new-password' }>>({ kind: 'new-password' })
  if (!answer) return
  const handle = await pickPlensToSave('Household.plens')
  if (!handle) return
  try {
    const client = getStoreClient()
    const opened = await client.request('create', { password: answer.password, deviceName: deviceName() })
    const lock = await tryLockFile(opened.fileId)
    if (!lock) throw new Error('the new file is locked by another tab')
    const file = { name: handle.name, handle, fileId: opened.fileId, encrypted: opened.encrypted }
    await attachWriter(file, lock, new FileChannel(opened.fileId), null)
    if (opened.recoveryWords) await showRecoveryKey(opened.recoveryWords)
    toast.success(`Created ${handle.name}`)
  } catch (err) {
    toast.error(`Could not create the file: ${errorText(err)}`)
  }
}

/**
 * Asks for the password (or the recovery key) until it's right or the user cancels, then opens with it. Resolves
 * with the result and whether the recovery key was used.
 */
async function withUnlock<T>(
  name: string,
  encrypted: boolean,
  open: (unlock: { password: string | undefined; recoveryWords?: string }) => Promise<T>,
): Promise<{ result: T; usedRecoveryKey: boolean } | null> {
  if (!encrypted) return { result: await open({ password: undefined }), usedRecoveryKey: false }
  let error: string | null = null
  for (;;) {
    const answer = await ask<Extract<Prompt, { kind: 'password' }>>({ kind: 'password', name, error })
    if (answer === null) return null
    try {
      if ('recoveryWords' in answer) {
        return {
          result: await open({ password: undefined, recoveryWords: answer.recoveryWords }),
          usedRecoveryKey: true,
        }
      }
      return { result: await open({ password: answer.password }), usedRecoveryKey: false }
    } catch (err) {
      if (err instanceof StoreError && err.code === 'wrong-password') {
        error = 'That password is not right. Try again.'
        continue
      }
      if (err instanceof StoreError && err.code === 'wrong-recovery-key') {
        error = "Those words aren't this file's recovery key. Check them and try again."
        continue
      }
      throw err
    }
  }
}

/** Opens a file handle: lock, recovery, migration, other-device and password questions as needed. */
export async function openPlensHandle(handle: FileSystemFileHandle): Promise<void> {
  if (!(await closePlens())) return
  const client = getStoreClient()
  let lock: FileLock | null = null
  let channel: FileChannel | null = null
  try {
    const bytes = await readBytes(handle)
    const info = await client.request('inspect', { bytes: bytes.slice() })
    const file = { name: handle.name, handle, fileId: info.fileId, encrypted: info.encrypted }
    channel = new FileChannel(info.fileId)
    lock = await tryLockFile(info.fileId)
    let snapshot: Uint8Array | null = null
    if (!lock) {
      // A tab editing the file answers at once. No answer means the lock belongs to a tab that just closed or
      // crashed, which releases it shortly.
      snapshot = await channel.requestSnapshot()
      if (snapshot === null) lock = await lockFileWithin(info.fileId, 3000)
    }

    if (!lock) {
      // Open for editing in another tab or window: follow it read-only [FR-STO-4].
      const reader = channel
      const opened = await withUnlock(handle.name, info.encrypted, async (unlock) => {
        const latest = (await reader.requestSnapshot()) ?? snapshot ?? bytes
        return client.request('openReadOnly', { bytes: latest, ...unlock })
      })
      if (!opened) return reader.close()
      attachReader(file, reader)
      await rememberRecent(handle)
      toast.info(`${handle.name} is open for editing in another window, so it opened read-only here.`)
      return
    }

    // Another computer is editing it [FR-STO-12]: open it read-only and follow the file on disk.
    if (leaseStatus(info.lease, deviceId(), 0, timings()) === 'held') {
      lock.release()
      lock = null
      const holder = info.lease!.deviceName
      const opened = await withUnlock(handle.name, info.encrypted, (unlock) =>
        client.request('openReadOnly', { bytes: bytes.slice(), ...unlock }),
      )
      if (!opened) return cancel()
      attachFollower(file, channel, info.contentVersion, info.lease)
      await rememberRecent(handle)
      toast.info(`${handle.name} is open on ${holder}, so it opened read-only here.`)
      return
    }

    let source: 'file' | 'working-copy' = 'file'
    const workingVersion = await client.request('workingCopyVersion', { fileId: info.fileId })
    if (workingVersion !== null && workingVersion > info.contentVersion) {
      const choice = await ask<Extract<Prompt, { kind: 'recover' }>>({ kind: 'recover', name: handle.name })
      if (!choice) return cancel()
      source = choice
    }
    if (info.needsMigration) {
      const ok = await ask<Extract<Prompt, { kind: 'migrate' }>>({ kind: 'migrate', name: handle.name })
      if (!ok) return cancel()
    }
    const opened = await withUnlock(handle.name, info.encrypted, (unlock) =>
      client.request('open', {
        bytes: bytes.slice(),
        ...unlock,
        deviceName: deviceName(),
        allowMigration: info.needsMigration,
        source,
      }),
    )
    if (!opened) return cancel()
    await attachWriter(file, lock, channel, info.lease)
    if (opened.usedRecoveryKey) {
      // Opened with the recovery key: the password was forgotten, so set a new one now.
      const password = await ask<Extract<Prompt, { kind: 'set-password' }>>({
        kind: 'set-password',
        title: 'Set a new password',
        description: `You opened ${handle.name} with its recovery key. Choose a new password; the recovery key keeps working.`,
      })
      if (password) await changePlensPassword(password)
    }
    toast.success(source === 'working-copy' ? `Recovered unsaved changes in ${handle.name}` : `Opened ${handle.name}`)
  } catch (err) {
    cancel()
    toast.error(`Could not open ${handle.name}: ${errorText(err)}`)
  }

  function cancel(): void {
    lock?.release()
    channel?.close()
  }
}

/** File › Open… */
export async function openPlens(): Promise<void> {
  const handle = await pickPlensToOpen()
  if (handle) await openPlensHandle(handle)
}

export async function openRecentPlens(recent: RecentFile): Promise<void> {
  if (!(await ensurePermission(recent.handle))) return
  try {
    await recent.handle.getFile()
  } catch {
    await forgetRecent(recent.handle)
    toast.error(`${recent.name} is no longer available.`)
    return
  }
  await openPlensHandle(recent.handle)
}

/**
 * File › Save a copy…: writes the current database to another file; the open file stays the same. A sample's copy
 * becomes the open file instead: a real file, saved as it changes [FR-HLP-2].
 */
export async function savePlensCopy(): Promise<void> {
  const { file } = usePlensFile.getState()
  if (!file) return
  const suggested = file.sample ? 'Household.plens' : file.name.replace(/\.plens$/, ' copy.plens')
  const handle = await pickPlensToSave(suggested)
  if (!handle) return
  try {
    // A plan edit still waiting to be written back goes into the copy too.
    const doc = useDocument.getState()
    if (doc.dirty && doc.file) {
      await getStoreClient().request('planPut', { doc: doc.file })
      useDocument.setState({ dirty: false })
    }
    await writeBytes(handle, await getStoreClient().request('export', {}))
    if (file.sample) {
      await openPlensHandle(handle)
      return
    }
    toast.success(`Saved a copy as ${handle.name}`)
  } catch (err) {
    toast.error(`Could not save a copy: ${errorText(err)}`)
  }
}

/**
 * Try a sample [FR-HLP-1, FR-HLP-2]: builds the sample household for today in a new, unencrypted working copy in
 * this browser (no file on disk, no password). Changes aren't saved; "Save a copy…" makes it a real file.
 */
export async function openSample(id: SampleId): Promise<void> {
  if (!(await closePlens())) return
  const def = sampleById(id)
  try {
    const client = getStoreClient()
    const opened = await client.request('create', { password: undefined, deviceName: deviceName() })
    const lock = await tryLockFile(opened.fileId)
    if (!lock) throw new Error('the sample is locked by another tab')
    const built = buildSample(def, todayIso())
    const CHUNK = 2_000
    for (let i = 0; i < built.commands.length; i += CHUNK)
      await client.request('commandBatch', { commands: built.commands.slice(i, i + CHUNK) as never })
    await client.request('planPut', { doc: built.plan })
    const channel = new FileChannel(opened.fileId)
    session = { autosaver: null, lock, channel, cleanups: [] }
    usePlensFile.setState({
      file: {
        name: `${def.id} ${def.title}`,
        handle: null,
        fileId: opened.fileId,
        encrypted: false,
        readOnly: false,
        sample: id,
      },
      autosave: { state: 'saved', lastSavedAt: null, error: null },
    })
    toast.success(`Opened the sample “${def.title}”. Changes aren’t saved.`)
  } catch (err) {
    toast.error(`Could not open the sample: ${errorText(err)}`)
  }
}

/** Saves now (Ctrl+S, the app being hidden, FR-STO-3), with any detail form's unsaved draft. */
export async function flushPlens(): Promise<boolean> {
  await savePendingDrafts()
  return session?.autosaver ? session.autosaver.flush() : true
}

/** True while changes aren't yet in the user's file. */
export function hasUnsavedPlens(): boolean {
  const { file, autosave } = usePlensFile.getState()
  return file !== null && !file.readOnly && autosave.state !== 'saved'
}

/** Shows a recovery key once, until the user confirms they've kept it [FR-STO-5]. */
async function showRecoveryKey(words: string[]): Promise<void> {
  await ask<Extract<Prompt, { kind: 'recovery-key' }>>({ kind: 'recovery-key', words })
}

/** A change made outside the change log (password, encryption): save it now. */
async function saveFileChange(): Promise<void> {
  session?.autosaver?.noteChange()
  await flushPlens()
}

/** Copies the file to the rolling OPFS backups and, at most daily, to the backup folder [FR-STO-6]. */
async function backUp(file: OpenPlens): Promise<void> {
  try {
    const bytes = await getStoreClient().request('export', {})
    await saveRollingBackup(file.fileId, bytes)
    const folder = await backupFolder()
    if (folder && (await ensurePermission(folder as unknown as FileSystemFileHandle))) {
      await writeFolderBackup(folder, file.name, bytes)
    }
  } catch (err) {
    toast.warning(`The backup of ${file.name} failed: ${errorText(err)}`)
  }
}

// File settings [FR-STO-5, FR-STO-6].

export async function changePlensPassword(password?: string): Promise<void> {
  const next =
    password ??
    (await ask<Extract<Prompt, { kind: 'set-password' }>>({
      kind: 'set-password',
      title: 'Change password',
      description: 'The recovery key keeps working with the new password.',
    }))
  if (!next) return
  try {
    await getStoreClient().request('changePassword', { newPassword: next })
    await saveFileChange()
    toast.success('Password changed')
  } catch (err) {
    toast.error(`Could not change the password: ${errorText(err)}`)
  }
}

export async function replacePlensRecoveryKey(): Promise<void> {
  const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
    kind: 'confirm',
    title: 'Create a new recovery key?',
    description: 'The current recovery key will stop working. Keep the new one somewhere safe.',
    action: 'Create new key',
  })
  if (!ok) return
  try {
    const { words } = await getStoreClient().request('newRecoveryKey', {})
    await saveFileChange()
    await showRecoveryKey(words)
  } catch (err) {
    toast.error(`Could not create a recovery key: ${errorText(err)}`)
  }
}

export async function setPlensEncryption(on: boolean): Promise<void> {
  const { file } = usePlensFile.getState()
  if (!file) return
  let password: string | undefined
  if (on) {
    const answer = await ask<Extract<Prompt, { kind: 'set-password' }>>({
      kind: 'set-password',
      title: 'Turn on encryption',
      description: 'Choose the password that will be needed to open this file.',
    })
    if (!answer) return
    password = answer
  } else {
    const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
      kind: 'confirm',
      title: 'Turn off encryption?',
      description:
        "Anyone who gets the file, or a backup of it, will be able to read your household's finances. Use this only for test files.",
      action: 'Turn off encryption',
    })
    if (!ok) return
  }
  try {
    const { recoveryWords } = await getStoreClient().request('setEncryption', { password })
    usePlensFile.setState({ file: { ...file, encrypted: on } })
    await saveFileChange()
    if (recoveryWords) await showRecoveryKey(recoveryWords)
    toast.success(on ? 'Encryption turned on' : 'Encryption turned off')
  } catch (err) {
    toast.error(`Could not change encryption: ${errorText(err)}`)
  }
}

/** The backup folder: kept in memory for this session and in IndexedDB across sessions. */
let backupFolderHandle: FileSystemDirectoryHandle | null | undefined

async function backupFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (backupFolderHandle === undefined) {
    backupFolderHandle = (await getStored<FileSystemDirectoryHandle>('backupFolder')) ?? null
    useBackupFolder.setState({ name: backupFolderHandle?.name ?? null })
  }
  return backupFolderHandle
}

/** The backup folder's name for pages (Setup marks File settings until one is chosen); undefined until read. */
export const useBackupFolder = create<{ name: string | null | undefined }>()(() => ({ name: undefined }))

/** Reads the backup folder once, so useBackupFolder has its name. */
export function loadBackupFolder(): void {
  void backupFolder()
}

export async function chooseBackupFolder(): Promise<string | null> {
  try {
    const folder = await window.showDirectoryPicker!({ id: 'plens-backups', mode: 'readwrite' })
    backupFolderHandle = folder
    useBackupFolder.setState({ name: folder.name })
    await putStored('backupFolder', folder)
    return folder.name
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    toast.error(`Could not use that folder: ${errorText(e)}`)
    return null
  }
}

export async function stopBackupFolder(): Promise<void> {
  backupFolderHandle = null
  useBackupFolder.setState({ name: null })
  await putStored('backupFolder', undefined)
}

export async function backupFolderName(): Promise<string | null> {
  return (await backupFolder())?.name ?? null
}

/** Saves one of the open file's rolling backups as a new file. */
export async function saveRollingBackupAs(name: string): Promise<void> {
  const { file } = usePlensFile.getState()
  if (!file) return
  const handle = await pickPlensToSave(`${file.name.replace(/\.plens$/, '')} backup ${name.slice(0, 10)}.plens`)
  if (!handle) return
  try {
    await writeBytes(handle, await readRollingBackup(file.fileId, name))
    toast.success(`Saved the backup as ${handle.name}`)
  } catch (err) {
    toast.error(`Could not save the backup: ${errorText(err)}`)
  }
}
