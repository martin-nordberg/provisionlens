import { expect, test } from 'bun:test'
import { FileFollower } from '@/store/file/follow.ts'
import type { Lease } from '@/store/ledger/ledgerFile.ts'

// P18.2 [FR-STO-12]: a read-only computer follows the file on disk. The "disk" here is a fake whose content is a JSON
// object with the change counter and lease, standing in for a .plens file's metadata.

const lease = (beat: number): Lease => ({
  deviceId: 'A',
  deviceName: 'Laptop',
  beat,
  at: 0,
  activeAt: 0,
  released: false,
})

function fakeDisk() {
  let state = { contentVersion: 1, lease: lease(1) as Lease | null }
  let modified = 1
  let reads = 0
  return {
    write(next: Partial<typeof state>) {
      state = { ...state, ...next }
      modified++
    },
    read: async () => {
      reads++
      return new File([JSON.stringify(state)], 'Household.plens', { lastModified: modified })
    },
    inspect: async (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)),
    get reads() {
      return reads
    },
  }
}

function follow(disk: ReturnType<typeof fakeDisk>) {
  const reloads: number[] = []
  const leases: (Lease | null)[] = []
  let checks = 0
  const timers: (() => void)[] = []
  const f = new FileFollower({
    read: disk.read,
    inspect: disk.inspect,
    version: 1,
    onContent: async (s) => {
      reloads.push(s.contentVersion)
    },
    onLease: (l) => leases.push(l),
    onCheck: () => checks++,
    intervalMs: 20_000,
    setTimer: (fn) => timers.push(fn),
    clearTimer: () => undefined,
  })
  return { f, reloads, leases, timers, checks: () => checks }
}

test('reloads when the content changes, and only then; reports every lease it reads', async () => {
  const disk = fakeDisk()
  const { f, reloads, leases } = follow(disk)
  await f.check()
  expect(reloads).toEqual([])
  expect(leases).toEqual([lease(1)])
  // A heartbeat: the lease moves on, the content doesn't.
  disk.write({ lease: lease(2) })
  await f.check()
  expect(reloads).toEqual([])
  expect(leases.at(-1)).toEqual(lease(2))
  disk.write({ contentVersion: 4, lease: lease(3) })
  await f.check()
  expect(reloads).toEqual([4])
  // The same version again (a lease-only change after it): no second reload.
  disk.write({ lease: lease(4) })
  await f.check()
  expect(reloads).toEqual([4])
})

test('an unchanged file (same modified time and size) isn’t read past its metadata; each check is reported', async () => {
  const disk = fakeDisk()
  const { f, leases, checks } = follow(disk)
  await f.check()
  await f.check()
  await f.check()
  expect(leases).toHaveLength(1)
  expect(checks()).toBe(3)
})

test('runs on its interval until stopped; a failed read is retried at the next one', async () => {
  const disk = fakeDisk()
  const errors: unknown[] = []
  const timers: (() => void)[] = []
  let fail = true
  const f = new FileFollower({
    read: async () => {
      if (fail) throw new DOMException('locked', 'NoModificationAllowedError')
      return disk.read()
    },
    inspect: disk.inspect,
    version: 1,
    onContent: async () => undefined,
    onLease: () => undefined,
    onError: (e) => errors.push(e),
    intervalMs: 20_000,
    setTimer: (fn) => timers.push(fn),
    clearTimer: () => undefined,
  })
  f.start()
  expect(timers).toHaveLength(1)
  timers.shift()!()
  await Bun.sleep(0)
  expect(errors).toHaveLength(1)
  expect(timers).toHaveLength(1)
  fail = false
  timers.shift()!()
  await Bun.sleep(0)
  expect(disk.reads).toBe(1)
  f.stop()
  timers.shift()?.()
  await Bun.sleep(0)
  expect(timers).toHaveLength(0)
})
