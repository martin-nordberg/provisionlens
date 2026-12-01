import { hasWork } from '@/engine/building/wages.ts'
import { ymYear } from '@/engine/core/dates.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import type { Phase } from '@/state/consoleStore.ts'

// The Console's phases [FR-UI-21, D: OQ-UI-4]: Building Years and Retiring Years are one simulation, so one Console
// shows either part of the timeline, or all of it. The hand-off is the first planned retirement among the adults with
// a work model.

/** Whether the plan has working years to show (an adult with pay or a business in the work model). */
export const hasWorkingYears = (prep: Prepared): boolean => prep.people.some((p) => p.present && hasWork(p.work))

/** The first retirement year (the first year without the earliest retiree's wages), or null. */
export function handOffYear(prep: Prepared): number | null {
  const years = prep.people
    .filter((p) => p.present && hasWork(p.work) && p.retireYM !== null)
    .map((p) => ymYear(p.retireYM!))
  return years.length > 0 ? Math.min(...years) : null
}

/** The years a phase covers (inclusive), or null for the whole timeline. */
export function phaseRange(prep: Prepared, phase: Phase): [number, number] | null {
  const hand = handOffYear(prep)
  if (phase === 'all' || hand === null || !hasWorkingYears(prep)) return null
  return phase === 'working' ? [prep.baseYear, hand] : [hand, prep.endYear]
}

export const inRange = (range: [number, number] | null) => (y: number) =>
  range === null || (y >= range[0] && y <= range[1])

/** Rows (or points) within a phase; the same array when the whole timeline is shown. */
export function crop<T extends { year: number }>(items: T[], range: [number, number] | null): T[] {
  return range === null ? items : items.filter((x) => x.year >= range[0] && x.year <= range[1])
}
