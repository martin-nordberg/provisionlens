import { noteError } from '@/app/diagnostics.ts'

/** An error's message for a toast or the diagnostics. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * For a failure that needn't stop what's under way but touches the household's data: kept for Copy diagnostics
 * rather than swallowed [code review 2026-12-15, Q1].
 */
export function logged(what: string): (err: unknown) => void {
  return (err) => noteError(`${what}: ${errorText(err)}`)
}

/** Starts editing the newly open file: autosave, the lease's heartbeat, and serving read-only tabs. */
