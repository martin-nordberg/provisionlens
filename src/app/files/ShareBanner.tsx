import { Button } from '@/components/ui/button'
import { ago } from '@/store/file/lease.ts'
import { deviceId } from '@/store/file/lock.ts'
import {
  allowShareFolder,
  askToEdit,
  dismissConflict,
  moveConflictToBackups,
  openConflictCopy,
  type ShareState,
  takeOverNow,
  usePlensFile,
} from './plensFile.ts'

// The banner for a file shared with another computer [FR-STO-12, FR-STO-14]: who is editing it and when they were
// last active, while this computer follows it read-only, with Ask to edit and Take over now.

/** The banner's words for the lease as this computer sees it. */
export function shareText(share: ShareState, now: number, me: string): string {
  const l = share.lease
  const who = l?.deviceName ?? 'Another computer'
  if (share.settling) return `Taking the file over… (a moment, in case ${who} takes it at the same time)`
  switch (share.status) {
    case 'held':
      return share.asked !== undefined
        ? `Read-only: asked ${who} to hand the file over…`
        : `Read-only: ${who} is editing, active ${ago(l!.activeAt, now)}.`
    case 'stale':
      return `Read-only: ${who} had it, but has stopped (no sign of it for ${ago(now - share.unchangedMs, now).replace(' ago', '')}).`
    case 'free':
      return l?.deviceId === me
        ? 'Read-only: you handed the file over. It’s yours again when you use it.'
        : `Read-only: ${who} has handed the file over. It’s yours when you use it.`
    case 'mine':
      return 'Read-only for now.'
  }
}

export function ShareBanner() {
  const share = usePlensFile((s) => s.share)
  const readOnly = usePlensFile((s) => s.file?.readOnly ?? false)
  if (!share || !readOnly) return null
  const held = share.status === 'held' || share.status === 'stale'
  return (
    <div
      role="status"
      data-testid="share-banner"
      className="no-print flex flex-wrap items-center gap-3 border-b bg-sky-50 px-3 py-1 text-sky-900 text-xs dark:bg-sky-950 dark:text-sky-100"
    >
      <span>{shareText(share, Date.now(), deviceId())}</span>
      {held && !share.settling && (
        <>
          {share.status === 'held' &&
            share.asked === undefined &&
            (share.folder ? (
              <Button size="sm" variant="outline" className="h-6" onClick={() => void askToEdit()}>
                Ask to edit
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                className="h-6"
                title="To ask the other computer to hand the file over, allow the folder the file is in."
                onClick={() => void allowShareFolder()}
              >
                Allow the folder…
              </Button>
            ))}
          <Button size="sm" variant="outline" className="h-6" onClick={() => void takeOverNow()}>
            Take over now
          </Button>
        </>
      )}
      {share.status === 'free' && !share.settling && (
        <Button size="sm" variant="outline" className="h-6" onClick={() => void takeOverNow()}>
          Edit now
        </Button>
      )}
    </div>
  )
}

/**
 * Conflict copies of the open file in its folder [FR-STO-16]: a sync service kept both versions when two edits
 * collided. ProvisionLens doesn't merge them; the warning names each copy and offers to open it read-only, move it to
 * the backup folder, or ignore it until it changes.
 */
export function ConflictBanner() {
  const conflicts = usePlensFile((s) => s.conflicts)
  if (conflicts.length === 0) return null
  return (
    <div
      role="alert"
      data-testid="conflict-banner"
      className="no-print grid gap-1 border-b bg-amber-50 px-3 py-1 text-amber-950 text-xs dark:bg-amber-950 dark:text-amber-50"
    >
      {conflicts.map((c) => (
        <div key={c.name} className="flex flex-wrap items-center gap-2">
          <span>
            The sync service made a conflict copy, <strong>{c.name}</strong> (changed{' '}
            {new Date(c.modified).toLocaleString()}): both computers edited the file. Its changes aren’t in this file.
          </span>
          <Button size="sm" variant="outline" className="h-6" onClick={() => void openConflictCopy(c.name)}>
            Open read-only
          </Button>
          <Button size="sm" variant="outline" className="h-6" onClick={() => void moveConflictToBackups(c.name)}>
            Move to the backup folder
          </Button>
          <Button size="sm" variant="ghost" className="h-6" onClick={() => void dismissConflict(c.name)}>
            Ignore
          </Button>
        </div>
      ))}
    </div>
  )
}
