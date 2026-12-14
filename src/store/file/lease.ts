// The writer's lease, shared between computers through a synced folder [FR-STO-11 to FR-STO-15, D: OQ-STO-8]. Pure
// rules with no clock, DOM or file of their own: the app passes the time, the last input and what's on disk. One
// device edits at a time; the others follow read-only. A sync service delivers the file late, so staleness is judged
// by when this device last saw the lease change, by its own clock, never by comparing the two computers' clocks.
import type { Lease } from '../ledger/ledgerFile.ts'

export interface LeaseTimings {
  /** How often the writer refreshes its lease (and saves). */
  heartbeatMs: number
  /** A lease unchanged this long, by the observer's clock, is stale: its device stopped (asleep, crashed, offline). */
  staleMs: number
  /** How often a read-only device checks the file on disk. */
  followMs: number
  /** No input this long and the writer hands the file over; null never does. */
  idleMs: number | null
  /** After writing its lease, a device taking over waits this long, read-only, then checks the lease is still its. */
  settleMs: number
  /** Input this recent counts as the user being active (for an automatic takeover). */
  activeMs: number
  /** A writer idle this long hands over at once when asked to; otherwise it asks its user. */
  requestIdleMs: number
  /** How long a writer's user has to answer a request before the file is handed over. */
  requestAnswerMs: number
  /** A gap this long between the writer's own checks means the computer was asleep (or the app suspended). */
  wakeMs: number
  /** After waking, the writer holds its saves this long unless the file on disk changes first (sync catching up). */
  wakeHoldMs: number
}

export const DEFAULT_TIMINGS: LeaseTimings = {
  heartbeatMs: 2 * 60_000,
  staleMs: 10 * 60_000,
  followMs: 20_000,
  idleMs: 15 * 60_000,
  settleMs: 60_000,
  activeMs: 60_000,
  requestIdleMs: 2 * 60_000,
  requestAnswerMs: 2 * 60_000,
  wakeMs: 2 * 60_000,
  wakeHoldMs: 60_000,
}

/** Who this device is, as the lease names it. */
export interface Me {
  deviceId: string
  deviceName: string
}

/**
 * The lease as this device sees it: `free` (none, or released), `mine`, `held` by another device that's alive, or
 * `stale` (held, but unchanged for `staleMs` of this device's time).
 */
export type LeaseStatus = 'free' | 'mine' | 'held' | 'stale'

/** Tracks when this device last saw another device's lease change, by its own clock. */
export class LeaseWatch {
  private key: string | null = null
  private since = 0

  /** Notes the lease as read now. */
  see(lease: Lease | null, now: number): void {
    const key = lease ? `${lease.deviceId}:${lease.beat}:${lease.released}` : ''
    if (key !== this.key) {
      this.key = key
      this.since = now
    }
  }

  /** How long the lease has been unchanged, by this device's clock (0 before it's seen). */
  unchangedFor(now: number): number {
    return this.key === null ? 0 : now - this.since
  }
}

export function leaseStatus(lease: Lease | null, me: string, unchangedMs: number, t: LeaseTimings): LeaseStatus {
  if (!lease || lease.released) return 'free'
  if (lease.deviceId === me) return 'mine'
  return unchangedMs >= t.staleMs ? 'stale' : 'held'
}

/** The lease this device writes when it takes the file: its beat continues the previous holder's. */
export function takeLease(me: Me, previous: Lease | null, now: number, lastInput: number): Lease {
  return {
    deviceId: me.deviceId,
    deviceName: me.deviceName,
    beat: (previous?.beat ?? 0) + 1,
    at: now,
    activeAt: lastInput,
    released: false,
  }
}

/** The writer's heartbeat: the counter moves on, with its time and last input. */
export function beat(lease: Lease, me: Me, now: number, lastInput: number): Lease {
  return { ...lease, deviceName: me.deviceName, beat: lease.beat + 1, at: now, activeAt: lastInput }
}

/** The lease given up (idle, or the file closed): another device may take it. */
export function release(lease: Lease, now: number): Lease {
  return { ...lease, beat: lease.beat + 1, at: now, released: true }
}

/** The writer has had no input for the idle time [FR-STO-13]. */
export function isIdle(lastInput: number, now: number, t: LeaseTimings): boolean {
  return t.idleMs !== null && now - lastInput >= t.idleMs
}

/** The user has had input recently [FR-STO-14]. */
export function isActive(lastInput: number, now: number, t: LeaseTimings): boolean {
  return now - lastInput < t.activeMs
}

/** What's on disk, read before a save: its change counter and lease. */
export interface DiskState {
  contentVersion: number
  lease: Lease | null
}

export type SaveCheck = { ok: true } | { ok: false; reason: 'taken' | 'changed' }

/**
 * Before every write [FR-STO-15]: the file must still be the one this device last wrote or read (no newer content)
 * and its lease must still be this device's (or, before its first save, the one it took the file from). An older
 * content version on disk is this device's own save not yet visible (or a late sync), not someone else's change, so
 * it doesn't stop the save.
 */
export function checkSave(disk: DiskState, known: number, me: string, took: Lease | null = null): SaveCheck {
  // The lease this device took the file from is still there until its first save writes its own.
  const from = took !== null && disk.lease?.deviceId === took.deviceId && disk.lease.beat === took.beat
  if (disk.lease && disk.lease.deviceId !== me && !from) return { ok: false, reason: 'taken' }
  if (disk.contentVersion > known) return { ok: false, reason: 'changed' }
  return { ok: true }
}

/**
 * A read-only device's next step [FR-STO-14]: take the file over when it's free or stale and the user is active (and
 * automatic takeover is on); otherwise keep following.
 */
export function followerAction(status: LeaseStatus, active: boolean, autoTakeover: boolean): 'follow' | 'take-over' {
  return (status === 'free' || status === 'stale') && active && autoTakeover ? 'take-over' : 'follow'
}

/** After the settle wait: the takeover stands only if the lease on disk is still this device's. */
export function settled(disk: Lease | null, me: string): boolean {
  return disk !== null && disk.deviceId === me && !disk.released
}

/** Another device's request to edit, kept beside the file (`<name>.request`) [FR-STO-14]. */
export interface EditRequest {
  deviceId: string
  deviceName: string
  /** When it was made, by the asking device's clock (shown only). */
  at: number
}

/**
 * The writer's answer to a request: none to answer (no request, or its own), hand over at once (idle long enough),
 * or ask its user.
 */
export function requestAction(
  request: EditRequest | null,
  me: string,
  lastInput: number,
  now: number,
  t: LeaseTimings,
): 'none' | 'hand-over' | 'ask' {
  if (!request || request.deviceId === me) return 'none'
  return now - lastInput >= t.requestIdleMs ? 'hand-over' : 'ask'
}

export function parseRequest(text: string): EditRequest | null {
  try {
    const r = JSON.parse(text) as Partial<EditRequest>
    return typeof r.deviceId === 'string' && typeof r.deviceName === 'string' && typeof r.at === 'number'
      ? { deviceId: r.deviceId, deviceName: r.deviceName, at: r.at }
      : null
  } catch {
    return null
  }
}

/** "3 minutes ago", for a lease's last activity by the holder's clock (approximate across computers). */
export function ago(at: number, now: number): string {
  const m = Math.max(0, Math.round((now - at) / 60_000))
  if (m < 1) return 'just now'
  if (m === 1) return 'a minute ago'
  if (m < 120) return `${m} minutes ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} hours ago`
  return `${Math.round(h / 24)} days ago`
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Whether `name` looks like a copy a sync service made of `fileName` when two edits collided [FR-STO-16]: OneDrive's
 * `<name>-<computer>.plens`, Google Drive's `<name> (1).plens`, Syncthing's `<name>.sync-conflict-….plens`, Dropbox's
 * `<name> (… conflicted copy …).plens`. A match is confirmed by the copy's file id before it's reported.
 */
export function isConflictCopyName(name: string, fileName: string): boolean {
  const m = /^(.*)\.plens$/i.exec(fileName)
  if (!m || name === fileName) return false
  const base = escapeRegExp(m[1]!)
  return [
    new RegExp(`^${base}-[^\\s()]+\\.plens$`, 'i'),
    new RegExp(`^${base} \\(\\d+\\)\\.plens$`, 'i'),
    new RegExp(`^${base}\\.sync-conflict-[^/]+\\.plens$`, 'i'),
    new RegExp(`^${base} \\([^)]*conflicted copy[^)]*\\)\\.plens$`, 'i'),
  ].some((r) => r.test(name))
}

/**
 * The writer woke [FR-STO-15]: its last check was `wakeMs` or more ago by its own clock, so it was asleep, off the
 * network or suspended, and the sync service may not have brought it the other computer's version yet.
 */
export function wokeUp(lastAlive: number, now: number, t: LeaseTimings): boolean {
  return now - lastAlive >= t.wakeMs
}

/**
 * A save held after waking may go ahead [FR-STO-15]: the file on disk (its modified time and size) is no longer this
 * computer's own last write, so the sync service has delivered something to check against; or the hold is over.
 */
export function wakeHoldOver(
  diskKey: string | null,
  writtenKey: string | null,
  holdUntil: number,
  now: number,
): boolean {
  return (diskKey !== null && diskKey !== writtenKey) || now >= holdUntil
}
