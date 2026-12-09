import type { EngineHousehold } from '../../schema/model.ts'
import { formatYM, type YM, ym, ymYear } from '../core/dates.ts'
import { type Prepared, prepare } from '../model/prepare.ts'
import { claimsOf, fraKey } from '../recommend/claims.ts'
import { runDeterministic } from '../sim/deterministic.ts'
import { drawContext, drawPath } from '../sim/monteCarlo.ts'
import { runPath, type YearRow } from '../sim/path.ts'

// Financial independence and the retirement date [FR-GOAL-20, FR-RET-8, D: OQ-BLD-20, D: OQ-BLD-26, RPT-BLD-9,
// RPT-RET-3].
// - The financial independence target is computed from the plan, not a multiple: run the plan with wages stopping at
//   the target date, take each later year's spending and taxes less income other than wages and investments (Social
//   Security, pensions, other income), and discount it to the date at the savings' expected real return. The
//   25 × spending rule of thumb is shown beside it.
// - The bridge check: money reachable before 59½ without penalty (cash, taxable, Roth) against the same net spending
//   over the years before the youngest adult reaches 59½ and before Social Security starts, whichever is later.
// - The earliest retirement date for an adult is searched like the claiming date: the mean path first, then Monte Carlo
//   forward while success falls short of the threshold and back while the year before passes. Success is no savings
//   shortfall and every must-have goal paid.

/** The file with every working adult retiring by `date` (wages stop then). */
export function withRetirementAt(
  file: EngineHousehold,
  scenarioId: string,
  date: string,
  who: readonly ('person1' | 'person2')[] = ['person1', 'person2'],
): EngineHousehold {
  return {
    ...file,
    scenarios: file.scenarios.map((s) => {
      if (s.id !== scenarioId) return s
      const work = { ...s.work }
      for (const k of who) {
        const w = work[k]
        if (w.salary > 0 || w.businesses.length > 0 || w.changes.length > 0)
          work[k] = { ...w, retireAt: w.retireAt && w.retireAt < date ? w.retireAt : date }
      }
      return { ...s, work }
    }),
  }
}

/** The savings' expected return, weighted by balance, after fees and inflation (at least zero). */
export function expectedRealReturn(prep: Prepared): number {
  const infl = prep.scenario.assumptions.inflation.mean
  let bal = 0
  let weighted = 0
  for (const a of prep.accounts) {
    bal += a.balance
    weighted += a.balance * (a.mean - a.fee)
  }
  return Math.max(0, (1 + (bal > 0 ? weighted / bal : infl)) / (1 + infl) - 1)
}

/** A year's spending and taxes less income other than investments (today's dollars): what savings must cover. */
export const netSpending = (r: YearRow): number =>
  (r.expenses + r.healthcare + r.totalTax - r.ss[0] - r.ss[1] - r.otherIncome - r.earnings) / r.price

/** What retirement needs at `fromYear` (today's dollars): each later year's net spending, discounted to then. */
export function retirementNeed(rows: readonly YearRow[], fromYear: number, realRate: number): number {
  let required = 0
  for (const r of rows) if (r.year >= fromYear) required += netSpending(r) / (1 + realRate) ** (r.year - fromYear)
  return required
}

/**
 * Retirement readiness each working year [FR-GOAL-20, RPT-BLD-9, D: OQ-UI-16]: liquid savings at the year's end as a
 * share of what retirement needs at the planned hand-off, both in today's dollars. 100% means the savings would cover
 * retirement from then on, on this path.
 */
export function readinessByYear(prep: Prepared, rows: readonly YearRow[], handOff: number): Map<number, number> {
  const need = retirementNeed(rows, handOff, expectedRealReturn(prep))
  const out = new Map<number, number>()
  if (need <= 0) return out
  for (const r of rows) if (r.year <= handOff) out.set(r.year, r.liquid / r.price / need)
  return out
}

export interface FiResult {
  /** Assets needed at the date (today's dollars). */
  required: number
  /** 25 × the first full year's spending after the date (today's dollars). */
  ruleOfThumb: number
  /** Investable savings at the end of the year before the date, on the plan's mean path (today's dollars). */
  assetsAtDate: number
  /** The expected real return used to discount. */
  realRate: number
  bridge: { endYear: number; need: number; accessible: number; ok: boolean }
}

export function fiAnalysis(file: EngineHousehold, scenarioId: string, date: YM): FiResult {
  const asPlanned = prepare(file, scenarioId)
  const planRows = runDeterministic(asPlanned, fraKey(asPlanned)).rows!
  const prep = prepare(withRetirementAt(file, scenarioId, formatYM(date)), scenarioId)
  const claim = fraKey(prep)
  const rows = runDeterministic(prep, claim).rows!
  const realRate = expectedRealReturn(prep)
  const dy = ymYear(date)
  const required = retirementNeed(rows, dy, realRate)
  const first = rows.find((r) => r.year === (date % 12 === 0 ? dy : dy + 1))
  const ruleOfThumb = first ? (25 * (first.expenses + first.healthcare)) / first.price : 0
  const before = planRows.find((r) => r.year === dy - 1)
  const assetsAtDate = before ? before.liquid / before.price : planRows[0]!.liquid / planRows[0]!.price
  // The bridge: until the youngest adult is 59½ and Social Security has started.
  const present = prep.people.filter((p) => p.present)
  const half = Math.max(...present.map((p) => ymYear(ym(p.age.birth.year, p.age.birth.month) + 59 * 12 + 6)))
  const claims = claimsOf(prep, claim).filter((_, i) => prep.people[i as 0 | 1].present)
  const ssStart = Math.min(...claims.map(ymYear))
  const endYear = Math.max(half, ssStart)
  let need = 0
  for (const r of rows)
    if (r.year >= dy && r.year < endYear) need += Math.max(0, netSpending(r)) / (1 + realRate) ** (r.year - dy)
  let accessible = 0
  const src = before ?? planRows[0]!
  for (const a of asPlanned.accounts)
    if ((a.kind === 'cash' || a.kind === 'taxable' || a.kind === 'roth') && !a.goalOnly)
      accessible += src.endBalances[a.index]! / src.price
  return {
    required,
    ruleOfThumb,
    assetsAtDate,
    realRate,
    bridge: { endYear, need, accessible, ok: accessible >= need },
  }
}

export interface RetirementSearch {
  person: 'person1' | 'person2'
  planned: string | null
  checked: { date: string; deterministic: boolean; probability?: number }[]
  results: { threshold: number; date: string | null; probability: number | null }[]
}

/** Success with an adult retiring at `date`: no savings shortfall, and every must-have goal paid. */
export function retirementSuccess(
  file: EngineHousehold,
  scenarioId: string,
  person: 'person1' | 'person2',
  date: string,
  paths: number,
  seed: number,
) {
  const prep = prepare(withRetirementAt(file, scenarioId, date, [person]), scenarioId)
  const ctx = drawContext(prep)
  const claim = fraKey(prep)
  let ok = 0
  for (let p = 0; p < paths; p++) {
    const s = runPath(prep, claim, drawPath(ctx, seed, p), { recordRows: false }).summary
    if (s.depletedYear === null && (s.goals?.mustHavesMet ?? true)) ok++
  }
  return ok / paths
}

/** The earliest retirement date (a year apart, in the planned month) for each success threshold [FR-RET-8]. */
export function earliestRetirement(
  file: EngineHousehold,
  scenarioId: string,
  person: 'person1' | 'person2',
  thresholds: readonly number[],
  o: { paths: number; seed: number },
): RetirementSearch {
  const s = file.scenarios.find((x) => x.id === scenarioId)!
  const planned = s.work[person].retireAt ?? null
  const month = planned?.slice(5, 7) ?? '01'
  const birth = Number(
    (person === 'person1' ? file.household.people.person1 : file.household.people.person2)!.birthDate.slice(0, 4),
  )
  const first = Number(file.household.baseDate.slice(0, 4)) + 1
  const last = Math.max(Number(planned?.slice(0, 4) ?? 0), birth + 70)
  const checked = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
    const date = `${first + i}-${month}`
    const prep = prepare(withRetirementAt(file, scenarioId, date, [person]), scenarioId)
    const r = runDeterministic(prep, fraKey(prep), false).summary
    return {
      date,
      deterministic: r.depletedYear === null && (r.goals?.mustHavesMet ?? true),
    } as RetirementSearch['checked'][number]
  })
  const prob = (i: number) => {
    const c = checked[i]!
    c.probability ??= retirementSuccess(file, scenarioId, person, c.date, o.paths, o.seed)
    return c.probability
  }
  const start = Math.max(
    0,
    checked.findIndex((c) => c.deterministic),
  )
  const results = thresholds.map((t) => {
    let i = start
    while (i < checked.length && prob(i) < t) i++
    if (i >= checked.length) return { threshold: t, date: null, probability: null }
    while (i > 0 && prob(i - 1) >= t) i--
    return { threshold: t, date: checked[i]!.date, probability: prob(i) }
  })
  return { person, planned, checked, results }
}
