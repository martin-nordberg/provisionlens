// Following a file another computer is editing [FR-STO-12]: every few seconds, look at the file on disk (its modified
// time and size first, so an unchanged file costs nothing), and when it has changed, read its change counter and lease.
// New content is handed on to reload; the lease always is, for the banner and the takeover rules. It never writes.
// Main thread; no DOM or React. Timers are injectable for tests.
import type { Lease } from '../ledger/ledgerFile.ts'

export interface DiskSnapshot {
  bytes: Uint8Array
  contentVersion: number
  lease: Lease | null
}

export interface FollowOptions {
  /** The file on disk now. */
  read: () => Promise<File>
  /** Reads a file's change counter and lease from its bytes (before the password). */
  inspect: (bytes: Uint8Array) => Promise<{ contentVersion: number; lease: Lease | null }>
  /** The content version this device has open. */
  version: number
  /** The file's content changed: reload from these bytes. */
  onContent: (s: DiskSnapshot) => Promise<void>
  /** Every check that read the file, with its lease (even when the content didn't change). */
  onLease: (lease: Lease | null) => void
  /** Called after each check, read or not, with whether it read the file (the takeover rules run here). */
  onCheck?: () => void
  /** A check failed (the file is missing or locked): shown, then retried at the next interval. */
  onError?: (err: unknown) => void
  intervalMs: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (timer: unknown) => void
}

export class FileFollower {
  private key: string | null = null
  private version: number
  private timer: unknown = null
  private stopped = false
  private running: Promise<void> | null = null
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (timer: unknown) => void

  private readonly opts: FollowOptions

  constructor(opts: FollowOptions) {
    this.opts = opts
    this.version = opts.version
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = opts.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>))
  }

  start(): void {
    this.schedule()
  }

  stop(): void {
    this.stopped = true
    if (this.timer !== null) this.clearTimer(this.timer)
    this.timer = null
  }

  /** Checks now (and on the usual interval after). Resolves when the check is done. */
  check(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  private schedule(): void {
    if (this.stopped) return
    this.timer = this.setTimer(() => {
      this.timer = null
      void this.check().finally(() => this.schedule())
    }, this.opts.intervalMs)
  }

  private async run(): Promise<void> {
    try {
      const file = await this.opts.read()
      const key = `${file.lastModified}:${file.size}`
      if (key !== this.key) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const { contentVersion, lease } = await this.opts.inspect(bytes.slice())
        if (this.stopped) return
        if (contentVersion !== this.version) {
          await this.opts.onContent({ bytes, contentVersion, lease })
          this.version = contentVersion
        }
        this.key = key
        this.opts.onLease(lease)
      }
    } catch (err) {
      this.opts.onError?.(err)
    }
    if (!this.stopped) this.opts.onCheck?.()
  }
}
