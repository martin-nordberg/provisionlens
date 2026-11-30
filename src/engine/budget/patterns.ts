import type { Frequency, Pattern } from '../../ledger/budget/pattern.ts'
import { clampedDay, daysInMonth, isoToDay, parseYmd, shiftWeekend, toDay } from './calendar.ts'

// Scheduled dates of a recurring pattern [FR-BUD-7, FR-BUD-8, FR-BUD-11]. The series starts at the anchor; its n-th
// date (n = 0 at the anchor) is computed directly, so an anchor years back costs nothing. Weekend shifting moves a
// scheduled date afterwards, so a shifted date can cross into the next or previous year; callers expand a few days
// past the year's ends and keep what lands inside.

type Recurring = Extract<Pattern, { kind: 'recurring' }>

/** A scheduled date and its index in the series (for occurrence counts). */
export interface Scheduled {
  day: number
  n: number
}

/** The series' dates with day numbers in [from, to]. */
export function seriesDates(freq: Frequency, anchor: string, from: number, to: number): Scheduled[] {
  const a = parseYmd(anchor)
  const anchorDay = toDay(a.y, a.m, a.d)
  const out: Scheduled[] = []
  switch (freq.unit) {
    case 'week': {
      const step = 7 * freq.every
      for (let n = Math.max(0, Math.ceil((from - anchorDay) / step)); anchorDay + n * step <= to; n++) {
        out.push({ day: anchorDay + n * step, n })
      }
      return out
    }
    case 'month':
    case 'year': {
      const months = freq.unit === 'month' ? freq.every : 12 * freq.every
      const dom = freq.unit === 'month' ? (freq.day ?? a.d) : a.d
      // Month offsets from the anchor's month: start a little before `from` and step until past `to`.
      const fromMonth =
        (new Date(from * 86_400_000).getUTCFullYear() - a.y) * 12 + new Date(from * 86_400_000).getUTCMonth() + 1 - a.m
      for (let n = Math.max(0, Math.floor((fromMonth - 1) / months)); ; n++) {
        const total = a.m - 1 + n * months
        const y = a.y + Math.floor(total / 12)
        const m = (total % 12) + 1
        const day = clampedDay(y, m, dom)
        if (day > to) break
        if (day >= from && day >= anchorDay) out.push({ day, n })
      }
      return out
    }
    case 'semimonth': {
      const [d1, d2] = [...freq.days].sort((x, y) => x - y) as [number, number]
      // Index the series by walking months from the anchor's; dates before the anchor aren't in it.
      let n = 0
      for (let k = a.y * 12 + a.m - 1; ; k++) {
        const y = Math.floor(k / 12)
        const m = (k % 12) + 1
        if (toDay(y, m, 1) > to) break
        for (const d of [d1, d2]) {
          const day = toDay(y, m, Math.min(d, daysInMonth(y, m)))
          if (day < anchorDay) continue
          if (day >= from && day <= to) out.push({ day, n })
          n++
        }
      }
      return out
    }
  }
}

/** The amount on a scheduled date: the last step on or before it, else the base amount [FR-BUD-9]. */
export function amountOn(p: Recurring, day: number): number {
  let amount = p.amount
  let best = Number.NEGATIVE_INFINITY
  for (const s of p.steps ?? []) {
    const from = isoToDay(s.from)
    if (from <= day && from >= best) {
      best = from
      amount = s.amount
    }
  }
  return amount
}

/** A recurring pattern's occurrences (day number and cents) landing in [from, to], after its duration and shifting. */
export function recurringOccurrences(p: Recurring, from: number, to: number): { day: number; amount: number }[] {
  const start = p.start !== undefined ? isoToDay(p.start) : Number.NEGATIVE_INFINITY
  const end = p.end !== undefined ? isoToDay(p.end) : Number.POSITIVE_INFINITY
  return seriesDates(p.frequency, p.anchor, from - 3, to + 3)
    .filter((s) => s.day >= start && s.day <= end && (p.count === undefined || s.n < p.count))
    .map((s) => ({ day: shiftWeekend(s.day, p.shift), amount: amountOn(p, s.day) }))
    .filter((o) => o.day >= from && o.day <= to)
}
