import { ago } from '@/store/file/lease.ts'
import { type ShareState, usePlensFile } from './plensFile.ts'

// The banner for a file shared with another computer [FR-STO-12]: who is editing it and when they were last active,
// while this computer follows it read-only.

/** The banner's words for the lease as this computer sees it. */
export function shareText(share: ShareState, now: number): string {
  const l = share.lease
  const who = l?.deviceName ?? 'Another computer'
  switch (share.status) {
    case 'held':
      return `Read-only: ${who} is editing, active ${ago(l!.activeAt, now)}.`
    case 'stale':
      return `Read-only: ${who} had it, but has stopped (no sign of it for ${ago(now - share.unchangedMs, now).replace(' ago', '')}).`
    case 'free':
      return `Read-only: ${who} has handed the file over.`
    case 'mine':
      return 'Read-only for now.'
  }
}

export function ShareBanner() {
  const share = usePlensFile((s) => s.share)
  const readOnly = usePlensFile((s) => s.file?.readOnly ?? false)
  if (!share || !readOnly) return null
  return (
    <div
      role="status"
      data-testid="share-banner"
      className="no-print flex flex-wrap items-center gap-3 border-b bg-sky-50 px-3 py-1 text-sky-900 text-xs dark:bg-sky-950 dark:text-sky-100"
    >
      <span>{shareText(share, Date.now())}</span>
    </div>
  )
}
