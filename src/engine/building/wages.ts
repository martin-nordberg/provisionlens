import type { WorkT } from '../../schema/model.ts'
import { parseYM, type YM, ym, ymMonth, ymYear } from '../core/dates.ts'

// Wages for each adult [FR-BLD-1, D: OQ-BLD-19]: pay now in base-date dollars, growing by real wage growth plus the
// expected inflation, with dated changes (a new salary, a raise, or a gap at zero) and bonuses, month by month until
// the retirement month. Wages are deterministic within a scenario, as ssmodel's projected earnings are, so they also
// extend the Social Security earnings record. Nominal dollars.

export interface WorkYear {
  year: number
  wages: number
}

/** Whether an adult's work model has pay or a business to project. */
export const hasWork = (w: WorkT): boolean =>
  w.salary > 0 || w.changes.length > 0 || w.bonuses.length > 0 || w.businesses.some((b) => b.netProfit > 0)

/**
 * A business's projected net profit by year [FR-BLD-8]: like wages, with its own real growth and dated changes, until
 * it ends (by default at the owner's retirement).
 */
export function projectProfit(
  w: WorkT,
  baseYM: YM,
  endYear: number,
  inflation: number,
  defaultGrowth: number,
): WorkYear[] {
  const total = new Map<number, number>()
  for (const b of w.businesses) {
    const growth = (1 + inflation) * (1 + (b.realGrowth ?? defaultGrowth)) - 1
    const asWork = {
      ...w,
      salary: b.netProfit,
      changes: b.changes,
      bonuses: [],
      ...((b.endAt ?? w.retireAt) ? { retireAt: (b.endAt ?? w.retireAt)! } : {}),
    }
    for (const y of projectWages(asWork, baseYM, endYear, growth)) total.set(y.year, (total.get(y.year) ?? 0) + y.wages)
  }
  return [...total].map(([year, wages]) => ({ year, wages }))
}

/**
 * Projected wages by year from the base month through `endYear`, stopping at the retirement month (`retireAt`, the
 * first month without pay). `growth` is the nominal yearly growth (expected inflation and real wage growth); a
 * base-date amount in month m is scaled by (1 + growth)^(months since the base month / 12).
 */
export function projectWages(
  w: WorkT,
  baseYM: YM,
  endYear: number,
  nominalGrowth: number,
  pauses: readonly { from: YM; to: YM; factor: number }[] = [],
): WorkYear[] {
  const changes = [...w.changes].sort((a, b) => a.date.localeCompare(b.date)).map((c) => ({ ...c, m: parseYM(c.date) }))
  const retire = w.retireAt ? parseYM(w.retireAt) : Number.POSITIVE_INFINITY
  const out: WorkYear[] = []
  let salary = w.salary
  let next = 0
  // Changes dated before the base month already apply.
  while (next < changes.length && changes[next]!.m <= baseYM) salary = apply(salary, changes[next++]!)
  for (let year = ymYear(baseYM); year <= endYear; year++) {
    let wages = 0
    for (let month = 1; month <= 12; month++) {
      const m = ym(year, month)
      if (m < baseYM) continue
      while (next < changes.length && changes[next]!.m <= m) salary = apply(salary, changes[next++]!)
      if (m >= retire) continue
      let scale = (1 + nominalGrowth) ** ((m - baseYM) / 12)
      // A career break cuts this month's pay [FR-GOAL-14].
      for (const p of pauses) if (m >= p.from && m <= p.to) scale *= p.factor
      wages += (salary / 12) * scale
      for (const b of w.bonuses) {
        const bm = parseYM(b.date)
        const until = b.until ? parseYM(b.until) : Number.POSITIVE_INFINITY
        const due = b.yearly ? m >= bm && ymMonth(m) === ymMonth(bm) && m <= until : m === bm
        if (due) wages += b.amount * scale
      }
    }
    out.push({ year, wages })
  }
  return out
}

function apply(salary: number, c: { salary?: number; raise?: number }): number {
  return c.salary !== undefined ? c.salary : salary * (1 + (c.raise ?? 0))
}

/** Years an adult works at all in a year (some pay before the retirement month). */
export function retirementYM(w: WorkT): YM | null {
  return w.retireAt ? parseYM(w.retireAt) : null
}
