// Calendar arithmetic for the budget engine [FR-BUD-11]: ISO dates as day numbers (days since 1970-01-01, UTC), so
// adding days and finding weekdays is integer math. No time zones: a budget date is a calendar date.

export type Ymd = { y: number; m: number; d: number }

export function parseYmd(iso: string): Ymd {
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) }
}

export const isLeap = (y: number) => y % 400 === 0 || (y % 4 === 0 && y % 100 !== 0)

export function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!
}

export function toDay(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d) / 86_400_000
}

export const isoToDay = (iso: string): number => {
  const { y, m, d } = parseYmd(iso)
  return toDay(y, m, d)
}

export function dayToIso(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10)
}

/** 0 = Sunday … 6 = Saturday. 1970-01-01 was a Thursday. */
export const weekday = (day: number): number => (((day + 4) % 7) + 7) % 7

/** A day of a month, where a day past the month's end (31 in April, 30 in February) is its last day [FR-BUD-11]. */
export function clampedDay(y: number, m: number, d: number): number {
  return toDay(y, m, Math.min(d, daysInMonth(y, m)))
}

/** Moves a Saturday or Sunday to the Friday before or the Monday after [D: OQ-BUD-7]; holidays aren't considered. */
export function shiftWeekend(day: number, shift: 'none' | 'earlier' | 'later' | undefined): number {
  const w = weekday(day)
  if (shift === 'earlier') return w === 6 ? day - 1 : w === 0 ? day - 2 : day
  if (shift === 'later') return w === 6 ? day + 2 : w === 0 ? day + 1 : day
  return day
}

/** The month (1–12) of a day number. */
export const monthOf = (day: number): number => new Date(day * 86_400_000).getUTCMonth() + 1
