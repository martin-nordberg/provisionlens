import type { DebtT, DependentT, GoalT, PersonalPropertyTaxT, ScenarioT } from '../../../schema/model.ts'
import { levelPayment } from '../../building/loans.ts'
import { formatYM, parseYM, type YM, ymYear } from '../../core/dates.ts'
import { giftRules } from '../../rules/tables.ts'

// Family goals and vehicles [FR-GOAL-8, FR-GOAL-9, FR-GOAL-13 to FR-GOAL-16, D: OQ-BLD-16, D: OQ-BLD-24]:
// - A vehicle (or major purchase) may be partly paid with a loan: each purchase's loan joins the debts at its month,
//   and the goal's need is the rest. Its personal property tax is paid where the state levies it (FR-TAX-13).
// - A new child or adoption adds a dependent born in the goal's month (so the child tax credit applies from that year,
//   through the tax engine), with childcare by age band until a chosen age and other yearly costs until 18.
// - A career break lowers or stops one adult's pay between two dates; projected earnings, and so the Social Security
//   record, reflect it.
// - Gifts to adult children are needs on their dates; a year's gifts to one child above the annual exclusion (doubled
//   for a married couple, who can split gifts) are flagged as needing a gift tax return. No tax is computed.

/** Childcare age bands in years: infant (under 3), preschool (3–5), after-school (6 up to the end age). */
const PRESCHOOL_AGE = 3
const SCHOOL_AGE = 6
const ADULT_AGE = 18

/** A new child's yearly costs by age (base-date dollars), month by month, from the birth month. */
export function childNeeds(g: GoalT, baseYM: YM, endYear: number): Float64Array {
  const baseYear = ymYear(baseYM)
  const out = new Float64Array(Math.max(0, endYear - baseYear + 1))
  const c = g.newChild
  if (!c || !g.date) return out
  const birth = parseYM(g.date)
  for (let m = Math.max(birth, baseYM); m < birth + ADULT_AGE * 12; m++) {
    const y = ymYear(m)
    if (y > endYear) break
    const age = Math.floor((m - birth) / 12)
    let yearly = c.other
    if (age < c.childcareEndAge)
      yearly += age < PRESCHOOL_AGE ? c.infant : age < SCHOOL_AGE ? c.preschool : c.afterSchool
    out[y - baseYear]! += yearly / 12
  }
  return out
}

/** Gifts to adult children as needs, by year (base-date dollars). */
export function giftNeeds(g: GoalT, baseYM: YM, endYear: number): Float64Array {
  const baseYear = ymYear(baseYM)
  const out = new Float64Array(Math.max(0, endYear - baseYear + 1))
  for (const gift of g.gifts ?? []) {
    const m = parseYM(gift.date)
    if (m >= baseYM && ymYear(m) <= endYear) out[ymYear(m) - baseYear]! += gift.amount
  }
  return out
}

/** The dependents new-child goals add, born (or adopted) in the goal's month. */
export function goalDependents(s: ScenarioT): DependentT[] {
  return s.goals
    .filter((g) => g.included && g.kind === 'new-child' && g.newChild && g.date)
    .map((g) => ({ name: g.newChild!.name, birthDate: `${g.date!}-15`, qualifying: true, student: false }))
}

/** Months an adult's pay is cut by a career break (or a similar goal), as a factor on that month's pay. */
export interface WagePause {
  from: YM
  to: YM
  factor: number
}

export function wagePauses(s: ScenarioT, person: 'person1' | 'person2'): WagePause[] {
  const out: WagePause[] = []
  for (const g of s.goals) {
    if (!g.included || !g.date) continue
    const span = { from: parseYM(g.date), to: g.end ? parseYM(g.end) : Number.POSITIVE_INFINITY }
    if (g.careerBreak?.person === person) out.push({ ...span, factor: 1 - g.careerBreak.cut })
    // Phased retirement: part-time pay before full retirement [FR-GOAL-21].
    if (g.phased?.person === person) out.push({ ...span, factor: g.phased.share })
    // Adult education: a pay cut during it and a raise after [FR-GOAL-27].
    if (g.education?.person === person) {
      if (g.education.cut > 0) out.push({ ...span, factor: 1 - g.education.cut })
      if (g.education.raiseAfter > 0 && Number.isFinite(span.to))
        out.push({ from: span.to + 1, to: Number.POSITIVE_INFINITY, factor: 1 + g.education.raiseAfter })
    }
  }
  return out
}

/** The loan for one purchase of a vehicle goal, as a debt starting at its month. */
export function vehicleLoans(s: ScenarioT, baseYM: YM): DebtT[] {
  const out: DebtT[] = []
  const infl = s.assumptions.inflation.mean
  for (const g of s.goals) {
    const v = g.vehicle
    if (!g.included || !v || v.loanShare <= 0 || !g.date) continue
    const start = parseYM(g.date)
    const last = g.end ? parseYM(g.end) : start + 100 * 12
    const step = (g.every ?? 1000) * 12
    for (let m = start; m <= last && ymYear(m) <= ymYear(baseYM) + 100; m += step) {
      if (m < baseYM) continue
      // The price grows with inflation from the base year, as the goal's need does.
      const grow = g.dollars === 'nominal' ? 1 : (1 + infl) ** (ymYear(m) - ymYear(baseYM))
      const balance = g.amount * v.loanShare * grow
      out.push({
        id: `${g.id}@${formatYM(m)}`,
        label: `${g.name} loan (${formatYM(m)})`,
        kind: 'auto',
        balance,
        asOf: formatYM(m),
        rate: v.rate,
        payment: levelPayment(balance, v.rate, v.termMonths),
        refinances: [],
      })
    }
  }
  return out
}

/** Vehicles' personal property tax from their first purchase on (through the goal's end, if any) [FR-TAX-13]. */
export function vehiclePropertyTaxes(s: ScenarioT): PersonalPropertyTaxT[] {
  return s.goals
    .filter((g) => g.included && g.vehicle && g.vehicle.propertyTax > 0 && g.date)
    .map((g) => ({
      label: `${g.name} property tax`,
      annual: g.vehicle!.propertyTax,
      start: g.date!,
      ...(g.end ? { end: g.end } : {}),
      indexing: 'inflation' as const,
      included: true,
    }))
}

export interface GiftFlag {
  child: string
  year: number
  total: number
  exclusion: number
}

/**
 * Years in which gifts to one child exceed the annual exclusion (per donor; doubled for a married couple splitting
 * gifts) [FR-GOAL-15, D: OQ-BLD-24]. Amounts in today's dollars against the exclusion projected with mean inflation.
 */
export function giftFlags(g: GoalT, married: boolean, baseYear: number, meanInflation: number): GiftFlag[] {
  const totals = new Map<string, number>()
  for (const gift of g.gifts ?? []) {
    const key = `${gift.child}|${gift.date.slice(0, 4)}`
    totals.set(key, (totals.get(key) ?? 0) + gift.amount)
  }
  const out: GiftFlag[] = []
  for (const [key, total] of totals) {
    const [child, y] = key.split('|') as [string, string]
    const year = Number(y)
    const factor = (1 + meanInflation) ** Math.max(0, year - giftRules.latestYear)
    // Today's-dollar gifts grow with inflation like the exclusion does, so compare in today's dollars.
    const exclusion =
      (giftRules.annualExclusion(year, factor) / (1 + meanInflation) ** Math.max(0, year - baseYear)) *
      (married ? 2 : 1)
    if (total > exclusion) out.push({ child, year, total, exclusion })
  }
  return out.sort((a, b) => a.year - b.year)
}
