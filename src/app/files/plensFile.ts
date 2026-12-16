import { toast } from 'sonner'
import { create } from 'zustand'
import { noteError } from '@/app/diagnostics.ts'
import { savePendingDrafts } from '@/app/ledger/draft.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { type SampleId, sampleById } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { getStoreClient, StoreError } from '@/state/storeClient.ts'
import { Autosaver, type AutosaveStatus } from '@/store/file/autosave.ts'
import {
  deleteRollingBackups,
  listRollingBackups,
  type RollingBackup,
  readRollingBackup,
  saveRollingBackup,
  writeFolderBackup,
} from '@/store/file/backup.ts'
import { FileChannel } from '@/store/file/broadcast.ts'
import { FileFollower } from '@/store/file/follow.ts'
import { ensurePermission, pickPlensToOpen, pickPlensToSave, readBytes, writeBytes } from '@/store/file/handles.ts'
import {
  ago,
  beat,
  checkSave,
  DEFAULT_TIMINGS,
  type EditRequest,
  followerAction,
  isActive,
  isConflictCopyName,
  isIdle,
  type LeaseStatus,
  type LeaseTimings,
  LeaseWatch,
  leaseStatus,
  type Me,
  parseRequest,
  release,
  requestAction,
  type SaveCheck,
  settled,
  takeLease,
  wakeHoldOver,
  wokeUp,
} from '@/store/file/lease.ts'
import { deviceId, type FileLock, lockFileWithin, tryLockFile } from '@/store/file/lock.ts'
import type { Lease } from '@/store/ledger/ledgerFile.ts'
import { lastInput, onInput, trackActivity } from './activity.ts'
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
  /** A save was refused because another computer has the file [FR-STO-15]: save this one's changes as a copy? */
  | {
      kind: 'set-aside'
      name: string
      who: string
      reason: 'taken' | 'changed'
      /** Why the changes couldn't be kept in this browser's backups; null when they were. */
      backupError: string | null
      resolve: (save: boolean) => void
    }
  /** Another computer asks to edit [FR-STO-14]: hand the file over (true) or keep editing. */
  | { kind: 'edit-request'; name: string; who: string; seconds: number; resolve: (handOver: boolean) => void }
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
  /** A sync service's conflict copy, opened read-only to look at [FR-STO-16]. */
  conflictCopy?: boolean
}

/** A copy of the open file that a sync service made when two edits collided [FR-STO-16]. */
export interface ConflictCopy {
  name: string
  /** When it last changed, ms since the epoch. */
  modified: number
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
  /** Taking the file over: waiting, read-only, to see the lease is still this computer's [FR-STO-14]. */
  settling?: boolean
  /** When this computer asked the editor to hand the file over, if it's waiting for an answer. */
  asked?: number
  /** This computer may read and write beside the file (the request to edit, conflict copies) [FR-STO-14, FR-STO-16]. */
  folder?: boolean
}

interface PlensState {
  file: OpenPlens | null
  autosave: AutosaveStatus
  prompt: Prompt | null
  share: ShareState | null
  /** Conflict copies of the open file found in its folder, not dismissed [FR-STO-16]. */
  conflicts: ConflictCopy[]
}

export const usePlensFile = create<PlensState>()(() => ({
  file: null,
  autosave: { state: 'saved', lastSavedAt: null, error: null },
  prompt: null,
  share: null,
  conflicts: [],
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
  /** Following another computer's edits through the file on disk [FR-STO-12]. */
  follow?: Follow
  /** The writer's checked saves [FR-STO-15]. */
  guard?: SaveGuard
} | null = null

/**
 * What the writer knows of the file on disk [FR-STO-15]: the content version it last wrote or read, the modified time
 * and size of its own last write (an unchanged file needs no check), and a refusal, once a check fails.
 */
interface SaveGuard {
  known: number
  writtenKey: string | null
  refused: { reason: 'taken' | 'changed'; lease: Lease | null } | null
  /** Saves are held until then after the computer woke, unless the file on disk changes first. */
  holdUntil: number | null
}

/** A follower's state: the file, the lease as last read, and when it last changed by this computer's clock. */
interface Follow {
  file: Omit<OpenPlens, 'readOnly'>
  watch: LeaseWatch
  lease: Lease | null
  follower: FileFollower
  share: () => ShareState
}

/** Ends a session's timers and subscriptions, leaving the worker's file open. */
function endSession(): void {
  if (!session) return
  for (const cleanup of session.cleanups) cleanup()
  session.autosaver?.dispose()
  session.cleanups = []
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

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

/**
 * For a failure that needn't stop what's under way but touches the household's data: kept for Copy diagnostics
 * rather than swallowed [code review 2026-12-15, Q1].
 */
function logged(what: string): (err: unknown) => void {
  return (err) => noteError(`${what}: ${errorText(err)}`)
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
  const guard: SaveGuard = {
    known: await client.request('contentVersion', {}),
    writtenKey: null,
    refused: null,
    holdUntil: null,
  }
  const diskKey = async () => {
    const disk = await file.handle!.getFile().catch(() => null)
    return disk ? `${disk.lastModified}:${disk.size}` : null
  }
  // Waking [FR-STO-15]: a long gap between this computer's own checks means it was asleep, and the sync service may
  // not have brought the other computer's version yet. Its saves wait for the file on disk to change, or for the hold
  // to end, before they're checked, so it doesn't save over a takeover it hasn't seen.
  let lastAlive = Date.now()
  const noticeWake = () => {
    const now = Date.now()
    if (wokeUp(lastAlive, now, timings()) && guard.holdUntil === null) guard.holdUntil = now + timings().wakeHoldMs
    lastAlive = now
  }
  const holdAfterWake = async () => {
    while (guard.holdUntil !== null && !wakeHoldOver(await diskKey(), guard.writtenKey, guard.holdUntil, Date.now()))
      await sleep(Math.min(1000, timings().followMs))
    guard.holdUntil = null
  }
  // Every write is checked first [FR-STO-15]: the file on disk must still be the one this computer last wrote or read,
  // and the lease still its own (or, before its first save, the one it took the file from).
  const save = async () => {
    const handle = file.handle!
    const stopIfRefused = () => {
      if (guard.refused) throw new Error(`${guard.refused.lease?.deviceName ?? 'Another computer'} has the file.`)
    }
    stopIfRefused()
    noticeWake()
    await holdAfterWake()
    stopIfRefused()
    const disk = await handle.getFile().catch(() => null)
    if (disk && disk.size > 0 && `${disk.lastModified}:${disk.size}` !== guard.writtenKey) {
      // Another file there (New or Save a copy over an existing file), or not a ledger at all: nothing to check.
      const info = await client
        .request('inspect', { bytes: new Uint8Array(await disk.arrayBuffer()) })
        .catch(() => null)
      const check: SaveCheck =
        info?.fileId === file.fileId ? checkSave(info, guard.known, deviceId(), previous) : { ok: true }
      if (info && !check.ok) {
        guard.refused = { reason: check.reason, lease: info.lease }
        throw new Error(`${info.lease?.deviceName ?? 'Another computer'} has the file.`)
      }
    }
    const bytes = await client.request('export', {})
    // Read after the export: a change in between only makes `known` newer than the disk, which is safe.
    const version = await client.request('contentVersion', {})
    await writeBytes(handle, bytes)
    guard.known = version
    const after = await handle.getFile().catch(() => null)
    guard.writtenKey = after ? `${after.lastModified}:${after.size}` : null
  }
  const autosaver = new Autosaver({ delayMs: autosaveDelay(), save })
  autosaver.subscribe((autosave) => {
    usePlensFile.setState({ autosave })
    if (autosave.state === 'error' && guard.refused && session?.guard === guard && !closing)
      void onSaveRefused(file, guard)
  })
  // The lease [FR-STO-11]: taken now, then refreshed by the heartbeat, which saves it.
  const writeLease = (lease: Lease) => {
    if (session) session.lease = lease
    return client.request('setLease', { lease })
  }
  const markOpen = () => writeLease(takeLease(me(), previous, Date.now(), lastInput()))
  const heartbeat = setInterval(() => {
    noticeWake()
    const current = session?.lease
    if (!current) return
    void writeLease(beat(current, me(), Date.now(), lastInput())).then(() => {
      autosaver.noteChange()
      return autosaver.flush()
    })
  }, timings().heartbeatMs)
  // Idle hand-off and requests to edit [FR-STO-13, FR-STO-14], checked as often as a follower checks the file.
  const watchdog = setInterval(() => {
    noticeWake()
    void writerCheck(file)
  }, timings().followMs)
  const onVisible = () => {
    if (document.visibilityState === 'visible') noticeWake()
  }
  document.addEventListener('visibilitychange', onVisible)
  const cleanups = [
    client.subscribe((n) => {
      if (n.kind !== 'change') return
      autosaver.noteChange()
      channel.announceChange()
    }),
    channel.serveSnapshots(() => client.request('export', {})),
    () => clearInterval(heartbeat),
    () => clearInterval(watchdog),
    () => document.removeEventListener('visibilitychange', onVisible),
  ]
  session = { autosaver, lock, channel, cleanups, guard }
  // The file is saved at once (below), so it shows as pending until then, never "Saved" before the first save.
  autosaver.noteChange()
  usePlensFile.setState({ file: { ...file, readOnly: false }, autosave: autosaver.current, share: null })
  await rememberRecent(file.handle!)
  // Record this device in the file and save, with any new, recovered or migrated content [FR-STO-4].
  await markOpen()
  await autosaver.flush()
  // Hiding the app backs it up only after this (FR-STO-6).
  backedUpVersion = await client.request('contentVersion', {})
}

/** Follows a file that another tab is editing: reload its snapshot after each announced change. */
function attachReader(file: Omit<OpenPlens, 'readOnly'>, channel: FileChannel): void {
  const client = getStoreClient()
  let timer: ReturnType<typeof setTimeout> | null = null
  let reloading = Promise.resolve()
  const refresh = () => {
    reloading = reloading.then(async () => {
      const bytes = await channel.requestSnapshot()
      if (bytes) await client.request('reload', { bytes }).catch(logged('Reloading the other tab’s changes'))
      if (bytes) await loadFilePlan().catch(logged('Reloading the plan'))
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
 * its content changes, and keeps the lease's status for the banner. It never writes the file (only, with the folder
 * allowed, its request to edit beside it). It takes the file over when the rules say so [FR-STO-14].
 */
function attachFollower(
  file: Omit<OpenPlens, 'readOnly'>,
  channel: FileChannel,
  version: number,
  lease: Lease | null,
  extra: Partial<ShareState> = {},
  /** Input before this time doesn't count toward a takeover (the input that handed the file over) [FR-STO-13]. */
  inputAfter = 0,
): void {
  const client = getStoreClient()
  trackActivity()
  const watch = new LeaseWatch()
  watch.see(lease, Date.now())
  let state: Partial<ShareState> = { ...extra }
  const share = (): ShareState => {
    const now = Date.now()
    const unchangedMs = watch.unchangedFor(now)
    const current = follow.lease
    return {
      ...state,
      lease: current,
      status: leaseStatus(current, deviceId(), unchangedMs, timings()),
      unchangedMs,
      checkedAt: now,
    }
  }
  const follower = new FileFollower({
    read: () => file.handle!.getFile(),
    inspect: async (bytes) => {
      const info = await client.request('inspect', { bytes })
      return { contentVersion: info.contentVersion, lease: info.lease }
    },
    version,
    onContent: async ({ bytes }) => {
      await client.request('reload', { bytes })
      await loadFilePlan().catch(logged('Reloading the plan'))
    },
    onLease: (l) => {
      follow.lease = l
      watch.see(l, Date.now())
    },
    onCheck: () => void followerCheck(),
    onError: () => undefined,
    intervalMs: timings().followMs,
  })
  const follow: Follow = { file, watch, lease, follower, share }
  /** After each check: the banner, an answer to this computer's request, and the takeover rules. */
  const followerCheck = async () => {
    if (session?.follow !== follow) return
    if (state.asked !== undefined) {
      const status = share().status
      if (status === 'held' && !(await readRequest(file))) {
        state = { ...state, asked: undefined }
        toast.info(`${follow.lease?.deviceName ?? 'The other computer'} is still editing ${file.name}.`)
      } else if (status !== 'held') state = { ...state, asked: undefined }
    }
    state = { ...state, folder: (await shareFolder(file)) !== null }
    await scanConflicts(file)
    usePlensFile.setState({ share: share() })
    maybeTakeOver()
  }
  const maybeTakeOver = () => {
    if (session?.follow !== follow) return
    const t = timings()
    // Active: recent input since the hand-off, or waiting for an answer to this computer's request to edit.
    const active = (lastInput() > inputAfter && isActive(lastInput(), Date.now(), t)) || state.asked !== undefined
    const action = followerAction(share().status, active, useSettings.getState().autoTakeover)
    if (action === 'take-over') void takeOver(false)
  }
  follower.start()
  session = { autosaver: null, lock: null, channel, cleanups: [() => follower.stop(), onInput(maybeTakeOver)], follow }
  usePlensFile.setState({ file: { ...file, readOnly: true }, share: share() })
  void followerCheck()
}

let taking = false

/**
 * Takes the file over [FR-STO-14]: reads it from disk, writes this computer's lease, waits the settle time read-only,
 * and edits only if the lease is still this computer's then; otherwise it goes back to following. `force` takes a
 * lease that's still held (Take over now, after the user confirmed).
 */
async function takeOver(force: boolean): Promise<void> {
  const s = session
  const f = s?.follow
  if (!s || !f || taking) return
  taking = true
  const client = getStoreClient()
  const { file } = f
  const t = timings()
  let lock: FileLock | null = null
  try {
    const bytes = await readBytes(file.handle!)
    const info = await client.request('inspect', { bytes: bytes.slice() })
    f.lease = info.lease
    f.watch.see(info.lease, Date.now())
    const status = leaseStatus(info.lease, deviceId(), f.watch.unchangedFor(Date.now()), t)
    if (!force && status !== 'free' && status !== 'stale') return
    lock = await tryLockFile(file.fileId)
    if (!lock) {
      toast.info(`${file.name} is open for editing in another window here.`)
      return
    }
    f.follower.stop()
    endSession()
    usePlensFile.setState({ share: { ...f.share(), settling: true } })
    await client.request('promote', { bytes, deviceName: deviceName() })
    const lease = takeLease(me(), info.lease, Date.now(), lastInput())
    await client.request('setLease', { lease })
    await writeBytes(file.handle!, await client.request('export', {}))
    await sleep(t.settleMs)
    if (session !== s) return lock.release()
    const after = await client.request('inspect', { bytes: await readBytes(file.handle!) })
    if (settled(after.lease, deviceId())) {
      session = null
      const previous = info.lease?.deviceName
      await attachWriter(file, lock, s.channel, lease)
      lock = null
      if (info.lease?.deviceId !== deviceId())
        toast.success(`You’re editing ${file.name} now${previous ? `; ${previous} is read-only` : ''}.`)
      return
    }
    // Another computer took it at the same moment: follow it.
    lock.release()
    lock = null
    const latest = await readBytes(file.handle!)
    const opened = await client.request('inspect', { bytes: latest.slice() })
    await client.request('demote', { bytes: latest, keepWorkingCopy: false })
    session = null
    attachFollower(file, s.channel, opened.contentVersion, opened.lease)
    toast.info(
      `${opened.lease?.deviceName ?? 'The other computer'} took ${file.name} first, so it stays read-only here.`,
    )
  } catch (err) {
    lock?.release()
    toast.error(`Could not take ${file.name} over: ${errorText(err)}`)
    if (session === s && s.follow === f && s.cleanups.length === 0) {
      session = null
      attachFollower(file, s.channel, -1, f.lease)
    }
  } finally {
    taking = false
  }
}

/**
 * A save was refused [FR-STO-15]: another computer took the file over (while this one slept, say) or changed it. This
 * one stops writing and follows the file read-only. Its changes since its last save aren't written over the other's:
 * they go into this browser's backups, and can be saved as a separate file.
 */
async function onSaveRefused(file: Omit<OpenPlens, 'readOnly'>, guard: SaveGuard): Promise<void> {
  const s = session
  if (!s || s.guard !== guard || !guard.refused) return
  const { reason, lease } = guard.refused
  const client = getStoreClient()
  endSession()
  s.guard = undefined
  try {
    const unsaved = (await client.request('contentVersion', {})) > guard.known
    const mine = unsaved ? await client.request('export', {}) : null
    const backupError = mine
      ? await saveRollingBackup(file.fileId, mine).then(
          () => null,
          (err: unknown) => errorText(err),
        )
      : null
    s.channel.announceClosed()
    const disk = await readBytes(file.handle!)
    const info = await client.request('inspect', { bytes: disk.slice() })
    await client.request('demote', { bytes: disk, keepWorkingCopy: false })
    s.lock?.release()
    session = null
    attachFollower(file, s.channel, info.contentVersion, info.lease)
    const who = lease?.deviceName ?? 'Another computer'
    if (!mine) {
      toast.info(`${who} has ${file.name} now, so it’s read-only here. Nothing here was unsaved.`)
      return
    }
    await keepSetAside(file, who, reason, mine, backupError)
  } catch (err) {
    toast.error(`${file.name}: ${errorText(err)}`)
  }
}

/**
 * Offers to save set-aside changes as a copy. When they couldn't be kept in the backups, asks again until they're
 * saved or the person discards them, rather than letting them go unnoticed.
 */
async function keepSetAside(
  file: Omit<OpenPlens, 'readOnly'>,
  who: string,
  reason: 'taken' | 'changed',
  mine: Uint8Array,
  backupError: string | null,
): Promise<void> {
  for (;;) {
    const save = await ask<Extract<Prompt, { kind: 'set-aside' }>>({
      kind: 'set-aside',
      name: file.name,
      who,
      reason,
      backupError,
    })
    if (!save) {
      if (backupError) toast.warning(`Your unsaved changes to ${file.name} were discarded.`)
      return
    }
    if ((await saveSetAside(file, mine)) || !backupError) return
  }
}

/**
 * Saves changes set aside by a refused save as their own file: "Household (Chris’s laptop 2026-12-13).plens".
 * Returns whether it saved them.
 */
async function saveSetAside(file: Omit<OpenPlens, 'readOnly'>, bytes: Uint8Array): Promise<boolean> {
  const name = `${file.name.replace(/\.plens$/i, '')} (${deviceName()} ${todayIso()}).plens`
  const handle = await pickPlensToSave(name)
  if (!handle) return false
  try {
    await writeBytes(handle, bytes)
    toast.success(`Saved your changes as ${handle.name}`)
    return true
  } catch (err) {
    toast.error(`Could not save your changes: ${errorText(err)}`)
    return false
  }
}

let closing = false
let handing = false

/**
 * The writer gives the file up [FR-STO-13, FR-STO-14]: saves, marks its lease released, and follows the file
 * read-only. Any input here takes it back while no other computer has.
 */
async function handOver(reason: 'idle' | 'request'): Promise<void> {
  const s = session
  const file = usePlensFile.getState().file
  if (!s?.autosaver || !s.lease || !file || file.readOnly || handing) return
  handing = true
  const client = getStoreClient()
  try {
    await savePendingDrafts()
    const released = release(s.lease, Date.now())
    await client.request('setLease', { lease: released })
    s.lease = released
    s.autosaver.noteChange()
    if (!(await s.autosaver.flushAll())) {
      if (s.guard?.refused) return // another computer has the file: onSaveRefused takes it from here
      // Not saved: keep editing, and take the lease back.
      const kept = beat(released, me(), Date.now(), lastInput())
      await client.request('setLease', { lease: { ...kept, released: false } })
      s.lease = { ...kept, released: false }
      return
    }
    if (reason === 'request') await removeRequest(file)
    const bytes = await client.request('export', {})
    endSession()
    s.channel.announceClosed()
    await client.request('demote', { bytes, keepWorkingCopy: false })
    s.lock?.release()
    const info = await client.request('inspect', { bytes: bytes.slice() })
    session = null
    // After a request, the asker takes it within a check or two; this computer takes it back only on later input.
    const t = timings()
    const quiet = Date.now() + (reason === 'request' ? 3 * t.followMs + t.settleMs : 0)
    attachFollower(file, s.channel, info.contentVersion, released, {}, quiet)
    toast.info(
      reason === 'idle'
        ? `You were idle, so ${file.name} is free for the other computer. It’s yours again when you use it.`
        : `${file.name} was handed over.`,
    )
  } catch (err) {
    toast.error(`Could not hand ${file.name} over: ${errorText(err)}`)
  } finally {
    handing = false
  }
}

let answering: string | null = null

/** The writer's regular check [FR-STO-13, FR-STO-14]: idle long enough, or another computer asking to edit. */
async function writerCheck(file: Omit<OpenPlens, 'readOnly'>): Promise<void> {
  if (!session?.autosaver || handing) return
  await scanConflicts(file)
  const t = timings()
  const now = Date.now()
  if (isIdle(lastInput(), now, t)) return handOver('idle')
  const request = await readRequest(file)
  const action = requestAction(request, deviceId(), lastInput(), now, t)
  if (action === 'none' || !request) return
  if (action === 'hand-over') return handOver('request')
  const key = `${request.deviceId}:${request.at}`
  if (answering === key) return
  answering = key
  const seconds = Math.round(t.requestAnswerMs / 1000)
  const timer = setTimeout(() => {
    const p = usePlensFile.getState().prompt
    if (p?.kind === 'edit-request') p.resolve(true)
  }, t.requestAnswerMs)
  const give = await ask<Extract<Prompt, { kind: 'edit-request' }>>({
    kind: 'edit-request',
    name: file.name,
    who: request.deviceName,
    seconds,
  })
  clearTimeout(timer)
  answering = null
  if (give) await handOver('request')
  else await removeRequest(file)
}

// The folder beside the file [FR-STO-14, FR-STO-16]: allowed once per file, for the request to edit (and, P18.5,
// conflict copies). Kept in IndexedDB like the backup folder.

const folders = new Map<string, FileSystemDirectoryHandle | null>()

/** The file's folder, if allowed and still granted; null otherwise. */
async function shareFolder(file: Omit<OpenPlens, 'readOnly'>): Promise<FileSystemDirectoryHandle | null> {
  if (!file.handle) return null
  if (!folders.has(file.fileId))
    folders.set(file.fileId, (await getStored<FileSystemDirectoryHandle>(`shareFolder:${file.fileId}`)) ?? null)
  const folder = folders.get(file.fileId) ?? null
  if (!folder) return null
  try {
    const granted = await (
      folder as unknown as { queryPermission(o: object): Promise<PermissionState> }
    ).queryPermission({ mode: 'readwrite' })
    return granted === 'granted' ? folder : null
  } catch {
    return null
  }
}

/** File settings, or the banner: allow the folder the open file is in. */
export async function allowShareFolder(): Promise<boolean> {
  const file = usePlensFile.getState().file
  if (!file?.handle) return false
  try {
    const folder = await window.showDirectoryPicker!({ id: 'plens-share', mode: 'readwrite' })
    const path = await (folder as unknown as { resolve(h: FileSystemHandle): Promise<string[] | null> }).resolve(
      file.handle,
    )
    if (path?.length !== 1) {
      toast.error(`Choose the folder ${file.name} is in.`)
      return false
    }
    folders.set(file.fileId, folder)
    await putStored(`shareFolder:${file.fileId}`, folder)
    const share = usePlensFile.getState().share
    if (share) usePlensFile.setState({ share: { ...share, folder: true } })
    toast.success(`${folder.name} is allowed: the other computer can ask to edit.`)
    return true
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return false
    toast.error(`Could not use that folder: ${errorText(e)}`)
    return false
  }
}

/** Whether the open file's folder is allowed (for File settings). */
export async function shareFolderAllowed(): Promise<boolean> {
  const file = usePlensFile.getState().file
  return file ? (await shareFolder(file)) !== null : false
}

const requestName = (file: { name: string }) => `${file.name}.request`

/** Copies already looked at (name, modified time and size → whether its file id matched), and the ones dismissed. */
const checkedCopies = new Map<string, boolean>()
const dismissed = new Set<string>()

/**
 * Looks in the file's folder for conflict copies of it [FR-STO-16]: names a sync service gives them, confirmed by the
 * file id inside. Runs at each check (writer or follower) once the folder is allowed.
 */
async function scanConflicts(file: Omit<OpenPlens, 'readOnly'>): Promise<void> {
  const folder = await shareFolder(file)
  if (!folder) return
  const found: ConflictCopy[] = []
  try {
    for await (const [name, handle] of (
      folder as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
    ).entries()) {
      if (handle.kind !== 'file' || !isConflictCopyName(name, file.name)) continue
      const f = await (handle as FileSystemFileHandle).getFile()
      const key = `${name}:${f.lastModified}:${f.size}`
      if (dismissed.has(key)) continue
      if (!checkedCopies.has(key)) {
        const info = await getStoreClient()
          .request('inspect', { bytes: new Uint8Array(await f.arrayBuffer()) })
          .catch(() => null)
        checkedCopies.set(key, info?.fileId === file.fileId)
      }
      if (checkedCopies.get(key)) found.push({ name, modified: f.lastModified })
    }
  } catch {
    return
  }
  const before = usePlensFile.getState().conflicts
  if (before.map((c) => c.name).join() !== found.map((c) => c.name).join()) usePlensFile.setState({ conflicts: found })
}

/** The warning's Ignore: hides a copy until it changes again. */
export async function dismissConflict(name: string): Promise<void> {
  const file = usePlensFile.getState().file
  const folder = file ? await shareFolder(file) : null
  if (folder) {
    const f = await (await folder.getFileHandle(name)).getFile()
    dismissed.add(`${name}:${f.lastModified}:${f.size}`)
  }
  usePlensFile.setState({ conflicts: usePlensFile.getState().conflicts.filter((c) => c.name !== name) })
}

/** The warning's Move to the backup folder: copies it there (choosing the folder if there's none), then removes it. */
export async function moveConflictToBackups(name: string): Promise<void> {
  const file = usePlensFile.getState().file
  const folder = file ? await shareFolder(file) : null
  if (!file || !folder) return
  const backups = (await backupFolder()) ?? ((await chooseBackupFolder()) ? await backupFolder() : null)
  if (!backups) return
  try {
    const bytes = new Uint8Array(await (await (await folder.getFileHandle(name)).getFile()).arrayBuffer())
    const target = await backups.getFileHandle(name, { create: true })
    await writeBytes(target as FileSystemFileHandle, bytes)
    await folder.removeEntry(name)
    usePlensFile.setState({ conflicts: usePlensFile.getState().conflicts.filter((c) => c.name !== name) })
    toast.success(`Moved ${name} to ${backups.name}.`)
  } catch (err) {
    toast.error(`Could not move ${name}: ${errorText(err)}`)
  }
}

/**
 * The warning's Open read-only: closes the open file and opens the conflict copy read-only, to look at (its changes
 * can be entered again in the file by hand) [FR-STO-16].
 */
export async function openConflictCopy(name: string): Promise<void> {
  const file = usePlensFile.getState().file
  const folder = file ? await shareFolder(file) : null
  if (!folder) return
  const handle = (await folder.getFileHandle(name)) as FileSystemFileHandle
  if (!(await closePlens())) return
  const client = getStoreClient()
  try {
    const bytes = await readBytes(handle)
    const info = await client.request('inspect', { bytes: bytes.slice() })
    const opened = await withUnlock(name, info.encrypted, (unlock) =>
      client.request('openReadOnly', { bytes, ...unlock }),
    )
    if (!opened) return
    const channel = new FileChannel(`${info.fileId}:copy`)
    session = { autosaver: null, lock: null, channel, cleanups: [] }
    usePlensFile.setState({
      file: { name, handle, fileId: info.fileId, encrypted: info.encrypted, readOnly: true, conflictCopy: true },
      share: null,
      conflicts: [],
    })
    toast.info(`${name} is open read-only. Open the shared file again to edit.`)
  } catch (err) {
    toast.error(`Could not open ${name}: ${errorText(err)}`)
  }
}

async function readRequest(file: Omit<OpenPlens, 'readOnly'>): Promise<EditRequest | null> {
  const folder = await shareFolder(file)
  if (!folder) return null
  try {
    const f = await (await folder.getFileHandle(requestName(file))).getFile()
    return parseRequest(await f.text())
  } catch {
    return null
  }
}

async function removeRequest(file: Omit<OpenPlens, 'readOnly'>): Promise<void> {
  const folder = await shareFolder(file)
  await folder?.removeEntry(requestName(file)).catch(() => undefined)
}

/** The banner's Ask to edit [FR-STO-14]: writes the request beside the file; the editor answers at its next check. */
export async function askToEdit(): Promise<void> {
  const s = session
  const f = s?.follow
  if (!f) return
  const folder = await shareFolder(f.file)
  if (!folder) return
  const request: EditRequest = { deviceId: deviceId(), deviceName: deviceName(), at: Date.now() }
  const handle = await folder.getFileHandle(requestName(f.file), { create: true })
  const w = await handle.createWritable()
  await w.write(JSON.stringify(request))
  await w.close()
  usePlensFile.setState({ share: { ...f.share(), asked: request.at, folder: true } })
  toast.info(`Asked ${f.lease?.deviceName ?? 'the other computer'} to hand ${f.file.name} over.`)
}

/** The banner's Take over now [FR-STO-14]: after a confirmation naming the editor and its last activity. */
export async function takeOverNow(): Promise<void> {
  const f = session?.follow
  if (!f) return
  const who = f.lease?.deviceName ?? 'the other computer'
  const status = f.share().status
  if (status === 'held' || status === 'stale') {
    const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
      kind: 'confirm',
      title: `Take ${f.file.name} over from ${who}?`,
      description:
        `${who} was last active ${ago(f.lease?.activeAt ?? 0, Date.now())}. Do this if it’s off or asleep. ` +
        'If it is still open there, it stops editing when it next tries to save, and its unsaved changes are set aside on that computer, not lost.',
      action: 'Take over',
    })
    if (!ok) return
  }
  await takeOver(true)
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
      await client
        .request('setLease', { lease: release(session.lease, Date.now()) })
        .catch(logged('Releasing the file on close'))
    autosaver.noteChange()
    closing = true
    saved = await autosaver.flushAll().finally(() => {
      closing = false
    })
    if (!saved && session.guard?.refused) {
      // Another computer has the file [FR-STO-15]: keep this one's changes in the backups, and close. If they can't
      // be kept there, ask to save them as a copy, as a refused save does (D1, code review 2026-12-15).
      const { refused, known } = session.guard
      const who = refused.lease?.deviceName ?? 'another computer'
      const mine = (await client.request('contentVersion', {})) > known ? await client.request('export', {}) : null
      const backupError = mine
        ? await saveRollingBackup(file.fileId, mine).then(
            () => null,
            (err: unknown) => {
              logged('Backing up on close')(err)
              return errorText(err)
            },
          )
        : null
      if (mine && backupError) await keepSetAside(file, who, refused.reason, mine, backupError)
      else
        toast.info(
          `${file.name} was closed without saving here: ${who} has it.${mine ? ' This computer’s changes are in its backups (File settings).' : ''}`,
        )
      saved = true
    } else if (!saved) {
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
  backedUpVersion = null
  await client.request('close', { keepWorkingCopy: !saved })
  lock?.release()
  usePlensFile.setState({
    file: null,
    share: null,
    conflicts: [],
    autosave: { state: 'saved', lastSavedAt: null, error: null },
  })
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
/** The open file's content version at its last backup: hiding the app backs it up again only after a change. */
let backedUpVersion: number | null = null

async function backUp(file: OpenPlens): Promise<void> {
  try {
    const client = getStoreClient()
    const version = await client.request('contentVersion', {})
    const bytes = await client.request('export', {})
    await saveRollingBackup(file.fileId, bytes)
    backedUpVersion = version
    const folder = await backupFolder()
    if (folder && (await ensurePermission(folder as unknown as FileSystemFileHandle))) {
      await writeFolderBackup(folder, file.name, bytes)
    }
  } catch (err) {
    toast.warning(`The backup of ${file.name} failed: ${errorText(err)}`)
  }
}

/**
 * Backs the open file up when the app is hidden, as closing it does [FR-STO-6]: closing the window or the browser
 * without File › Close hides the app first, so the backups are written then, after the save. Only when the file has
 * changed since its last backup, and only on the computer editing it.
 */
export async function backUpOnHide(): Promise<void> {
  const file = usePlensFile.getState().file
  if (!file || file.readOnly || !session?.autosaver || file.sample) return
  if ((await getStoreClient().request('contentVersion', {})) === backedUpVersion) return
  await backUp(file)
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
    if (on) await offerToDeletePlainBackups(file.fileId)
  } catch (err) {
    toast.error(`Could not change encryption: ${errorText(err)}`)
  }
}

/** The open file's rolling backups as File settings lists them; refreshRollingBackups reads them again. */
export const useRollingBackups = create<{ list: RollingBackup[] }>()(() => ({ list: [] }))

export async function refreshRollingBackups(fileId: string): Promise<void> {
  useRollingBackups.setState({ list: await listRollingBackups(fileId) })
}

/** Backups made before encryption was turned on are still readable: offers to delete the ones in this browser. */
async function offerToDeletePlainBackups(fileId: string): Promise<void> {
  const backups = await listRollingBackups(fileId)
  if (backups.length === 0) return
  const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
    kind: 'confirm',
    title: 'Delete the unencrypted backups?',
    description: `This browser keeps ${backups.length === 1 ? '1 backup' : `${backups.length} backups`} of this file from before encryption was turned on, and anyone using this computer could read them. Copies in a backup folder, or saved elsewhere, are not changed: delete those yourself.`,
    action: 'Delete them',
  })
  if (!ok) return
  try {
    await deleteRollingBackups(fileId)
    await refreshRollingBackups(fileId)
    toast.success('Unencrypted backups deleted')
  } catch (err) {
    toast.error(`Could not delete the backups: ${errorText(err)}`)
  }
}

/** The open file's kept plan versions as File settings lists them [code review 2026-12-15, D3]. */
export const usePlanHistory = create<{ list: { id: number; savedAt: string }[] }>()(() => ({ list: [] }))

export async function refreshPlanHistory(): Promise<void> {
  usePlanHistory.setState({ list: await getStoreClient().request('planHistory', {}) })
}

/** Restores a kept version of the plan, after asking; the current plan is kept, so this can be undone the same way. */
export async function restorePlanVersion(id: number, savedAt: string): Promise<void> {
  const when = new Date(savedAt).toLocaleString()
  const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
    kind: 'confirm',
    title: 'Restore this version of the plan?',
    description: `The plan goes back to how it was on ${when}. The ledger isn’t changed, and the plan as it is now is kept in the history, so you can come back to it.`,
    action: 'Restore',
  })
  if (!ok) return
  try {
    await getStoreClient().request('planRestore', { versionId: id })
    await loadFilePlan()
    await saveFileChange()
    await refreshPlanHistory()
    toast.success(`Restored the plan from ${when}`)
  } catch (err) {
    toast.error(`Could not restore the plan: ${errorText(err)}`)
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
