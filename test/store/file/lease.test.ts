import { describe, expect, test } from 'bun:test'
import {
  ago,
  beat,
  checkSave,
  DEFAULT_TIMINGS,
  followerAction,
  isActive,
  isConflictCopyName,
  isIdle,
  LeaseWatch,
  leaseStatus,
  parseRequest,
  release,
  requestAction,
  settled,
  DEFAULT_TIMINGS as t,
  takeLease,
  wakeHoldOver,
  wokeUp,
} from '@/store/file/lease.ts'
import type { Lease } from '@/store/ledger/ledgerFile.ts'

// P18.1 [FR-STO-11 to FR-STO-15, NFR-TEST-20]: the writer's lease between two computers sharing a file through a
// synced folder. Times are ms; each test runs its own fake clock.

const A = { deviceId: 'A', deviceName: 'Chris’s laptop' }
const B = { deviceId: 'B', deviceName: 'Pat’s laptop' }
const MIN = 60_000

describe('the lease', () => {
  test('taking, beating and releasing it', () => {
    const a = takeLease(A, null, 10 * MIN + 5_000, 9 * MIN + 30_000)
    expect(a).toEqual({ ...A, beat: 1, at: 10 * MIN + 5_000, activeAt: 9 * MIN + 30_000, released: false })
    const a2 = beat(a, A, 12 * MIN, 11 * MIN + 59_000)
    expect(a2).toMatchObject({ beat: 2, at: 12 * MIN, activeAt: 11 * MIN + 59_000, released: false })
    const r = release(a2, 13 * MIN)
    expect(r).toMatchObject({ beat: 3, released: true })
    // The next holder continues the counter, so another device sees a change even if both beats were equal.
    expect(takeLease(B, r, 14 * MIN, 14 * MIN).beat).toBe(4)
  })

  test('its status: free, mine, held, or stale after ten minutes unchanged by the observer’s clock', () => {
    const a = takeLease(A, null, 0, 0)
    expect(leaseStatus(null, 'B', 0, t)).toBe('free')
    expect(leaseStatus(release(a, 1), 'B', 0, t)).toBe('free')
    expect(leaseStatus(a, 'A', 0, t)).toBe('mine')
    expect(leaseStatus(a, 'B', 9 * MIN, t)).toBe('held')
    expect(leaseStatus(a, 'B', 10 * MIN, t)).toBe('stale')
  })

  test('staleness is judged by when this device saw the lease change, not by the holder’s clock', () => {
    const w = new LeaseWatch()
    expect(w.unchangedFor(1_000)).toBe(0)
    // The holder's clock is three hours behind: its lease's `at` looks old, but it's beating.
    let a: Lease = takeLease(A, null, -3 * 60 * MIN, -3 * 60 * MIN)
    w.see(a, 0)
    for (let now = 2 * MIN; now <= 20 * MIN; now += 2 * MIN) {
      a = beat(a, A, now - 3 * 60 * MIN, now - 3 * 60 * MIN)
      w.see(a, now)
      expect(leaseStatus(a, 'B', w.unchangedFor(now), t)).toBe('held')
    }
    // It stops (the laptop sleeps): ten minutes later, by this device's clock, it's stale.
    w.see(a, 29 * MIN)
    expect(leaseStatus(a, 'B', w.unchangedFor(29 * MIN), t)).toBe('held')
    expect(leaseStatus(a, 'B', w.unchangedFor(30 * MIN), t)).toBe('stale')
    // Seeing it change again (it woke) starts the count over.
    w.see(beat(a, A, 0, 0), 31 * MIN)
    expect(w.unchangedFor(31 * MIN)).toBe(0)
  })

  test('idle and active', () => {
    expect(isIdle(0, 14 * MIN, t)).toBe(false)
    expect(isIdle(0, 15 * MIN, t)).toBe(true)
    expect(isIdle(0, 999 * MIN, { ...t, idleMs: null })).toBe(false)
    expect(isActive(0, 59_000, t)).toBe(true)
    expect(isActive(0, MIN, t)).toBe(false)
  })
})

describe('saves are checked against the disk', () => {
  const mine = takeLease(A, null, 0, 0)
  test('the file still the one last written or read, and the lease still mine: save', () => {
    expect(checkSave({ contentVersion: 7, lease: mine }, 7, 'A')).toEqual({ ok: true })
    // This device's last save not yet visible (or a late sync): still safe.
    expect(checkSave({ contentVersion: 6, lease: mine }, 7, 'A')).toEqual({ ok: true })
    expect(checkSave({ contentVersion: 7, lease: null }, 7, 'A')).toEqual({ ok: true })
  })
  test('another device has taken the file, or changed it: refuse', () => {
    expect(checkSave({ contentVersion: 7, lease: takeLease(B, mine, 1, 1) }, 7, 'A')).toEqual({
      ok: false,
      reason: 'taken',
    })
    // Taken and released again by the other device: still not mine.
    expect(checkSave({ contentVersion: 9, lease: release(takeLease(B, mine, 1, 1), 2) }, 7, 'A')).toMatchObject({
      reason: 'taken',
    })
    expect(checkSave({ contentVersion: 8, lease: mine }, 7, 'A')).toEqual({ ok: false, reason: 'changed' })
  })
  test('before its first save, the lease it took the file from is still on disk: save', () => {
    const theirs = release(takeLease(B, null, 0, 0), 1)
    expect(checkSave({ contentVersion: 7, lease: theirs }, 7, 'A', theirs)).toEqual({ ok: true })
    // But a newer lease of theirs (they took it back) is not.
    const again = takeLease(B, theirs, 2, 2)
    expect(checkSave({ contentVersion: 7, lease: again }, 7, 'A', theirs)).toMatchObject({ reason: 'taken' })
  })
})

describe('the read-only device', () => {
  test('takes the file when it’s free or stale and its user is active, with automatic takeover on', () => {
    expect(followerAction('free', true, true)).toBe('take-over')
    expect(followerAction('stale', true, true)).toBe('take-over')
    expect(followerAction('held', true, true)).toBe('follow')
    expect(followerAction('free', false, true)).toBe('follow')
    expect(followerAction('free', true, false)).toBe('follow')
  })

  test('after the settle wait, the takeover stands only if the lease is still its own', () => {
    const b = takeLease(B, null, 0, 0)
    expect(settled(b, 'B')).toBe(true)
    expect(settled(takeLease(A, b, 1, 1), 'B')).toBe(false)
    expect(settled(release(b, 1), 'B')).toBe(false)
    expect(settled(null, 'B')).toBe(false)
  })

  test('two devices taking over at once: the later write wins and the other sees it at its settle check', () => {
    // A synced file holds whichever write arrived last; each device reads it after its settle wait.
    const free = release(takeLease(A, null, 0, 0), MIN)
    const a = takeLease(A, free, 2 * MIN, 2 * MIN)
    const b = takeLease(B, free, 2 * MIN, 2 * MIN)
    const disk = b
    expect(settled(disk, 'A')).toBe(false)
    expect(settled(disk, 'B')).toBe(true)
    expect(a.beat).toBe(b.beat)
  })
})

describe('a request to edit', () => {
  const req = { deviceId: 'B', deviceName: 'Pat’s laptop', at: 0 }
  test('the writer hands over at once when idle two minutes, else asks its user', () => {
    expect(requestAction(null, 'A', 0, 0, t)).toBe('none')
    expect(requestAction({ ...req, deviceId: 'A' }, 'A', 0, 10 * MIN, t)).toBe('none')
    expect(requestAction(req, 'A', 0, 2 * MIN, t)).toBe('hand-over')
    expect(requestAction(req, 'A', 0, 90_000, t)).toBe('ask')
  })
  test('it reads back from its file, and junk is no request', () => {
    expect(parseRequest(JSON.stringify(req))).toEqual(req)
    expect(parseRequest('{"deviceId":1}')).toBeNull()
    expect(parseRequest('not json')).toBeNull()
  })
})

test('how long ago, in words', () => {
  expect(ago(0, 20_000)).toBe('just now')
  expect(ago(0, MIN)).toBe('a minute ago')
  expect(ago(0, 3 * MIN)).toBe('3 minutes ago')
  expect(ago(0, 3 * 60 * MIN)).toBe('3 hours ago')
  expect(ago(0, 3 * 24 * 60 * MIN)).toBe('3 days ago')
})

test('conflict copies by their names, as each sync service makes them', () => {
  const ok = [
    'Household-DESKTOP-4FJ2K.plens',
    'Household-Pats-Laptop.plens',
    'Household (1).plens',
    'Household.sync-conflict-20261213-101500-ABCDEFG.plens',
    'Household (Pat’s conflicted copy 2026-12-13).plens',
  ]
  for (const n of ok) expect(isConflictCopyName(n, 'Household.plens')).toBe(true)
  const not = [
    'Household.plens',
    'Household 2026-11-23.plens', // a backup folder copy
    'Household (Chris’s laptop 2026-12-13).plens', // changes set aside and saved as a copy
    'Household copy.plens',
    'Other-DESKTOP.plens',
    'Household.plens.request',
  ]
  for (const n of not) expect(isConflictCopyName(n, 'Household.plens')).toBe(false)
  // Names with regex characters are matched literally.
  expect(isConflictCopyName('Plan (2026) (1).plens', 'Plan (2026).plens')).toBe(true)
})

describe('waking [FR-STO-15]', () => {
  const t = DEFAULT_TIMINGS
  test('a gap of wakeMs between the writer’s own checks means it woke', () => {
    expect(wokeUp(0, t.followMs, t)).toBe(false)
    expect(wokeUp(0, t.wakeMs - 1, t)).toBe(false)
    expect(wokeUp(0, t.wakeMs, t)).toBe(true)
  })
  test('a held save goes ahead once the disk changes or the hold ends', () => {
    // The disk is still this computer's own last write: the sync service hasn't caught up.
    expect(wakeHoldOver('100:5', '100:5', 1000, 999)).toBe(false)
    expect(wakeHoldOver('100:5', '100:5', 1000, 1000)).toBe(true)
    // Something else arrived: check it now.
    expect(wakeHoldOver('200:6', '100:5', 1000, 0)).toBe(true)
    // Before its first save the computer has no write of its own, so any file there is something to check.
    expect(wakeHoldOver('100:5', null, 1000, 0)).toBe(true)
    // The file can't be read: wait out the hold.
    expect(wakeHoldOver(null, '100:5', 1000, 0)).toBe(false)
  })
})
