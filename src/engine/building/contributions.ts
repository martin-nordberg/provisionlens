import type { ContributionLimits, FilingStatus } from '../rules/tables.ts'

// Saving from pay [FR-BLD-2, FR-BLD-10, D: OQ-BLD-10, D: OQ-BLD-11, D: OQ-BLD-12]. Limits come from rule data
// (data/rules/irs/limits.json, read through limitRules); contributions above a limit are capped with a warning.
// Dollars. Ages are attained by the end of the year, as the catch-up rules count them.

/**
 * An adult's elective deferral limit across all their employer plans (IRC 402(g)), with the age-50 catch-up
 * (IRC 414(v)) or, for ages 60 through 63, the higher catch-up in its place (IRC 414(v)(2)(E), SECURE 2.0 sec. 109).
 */
export function deferralLimit(age: number, L: ContributionLimits): { base: number; catchUp: number } {
  const catchUp = age >= 60 && age <= 63 ? L.catchUp6063 : age >= 50 ? L.catchUp : 0
  return { base: L.deferral, catchUp }
}

export interface MatchTierInput {
  rate: number
  upTo: number
}

/** The employer match on a deferral (a share of pay), by up to two tiers: e.g. 100% of the first 3%, 50% of the next 2%. */
export function employerMatch(deferral: number, pay: number, tiers: readonly MatchTierInput[]): number {
  if (pay <= 0) return 0
  let share = deferral / pay
  let match = 0
  for (const t of tiers) {
    const inTier = Math.min(Math.max(0, share), t.upTo)
    match += t.rate * inTier * pay
    share -= inTier
  }
  return match
}

/** The deferral share of pay that earns the whole match. */
export function fullMatchShare(tiers: readonly MatchTierInput[]): number {
  return tiers.reduce((s, t) => s + t.upTo, 0)
}

export interface PlanInput {
  pay: number
  /** The employee's elected deferral for the year. */
  elected: number
  rothShare: number
  match: readonly MatchTierInput[]
  nonElective: number
  age: number
  /** Deferrals already made this year to other employer plans (402(g) is per person). */
  otherDeferrals: number
  /** Last year's FICA wages from this employer, for the Roth catch-up rule. */
  priorYearWages: number
  /** The rule applies from 2026 (final regulations); false before. */
  rothCatchUpRuleInForce: boolean
  limits: ContributionLimits
}

export interface PlanResult {
  traditional: number
  roth: number
  employer: number
  /** The elected amount above the limits, not contributed. */
  capped: number
  warnings: string[]
}

/**
 * An employer-plan contribution (401(k), 403(b), 457(b), TSP): the elected deferral capped by the 402(g) limit plus
 * catch-up (shared with the person's other plans), with catch-up made Roth for prior-year wages above the threshold
 * (IRC 414(v)(7)); the employer match on what was deferred plus any non-elective contribution, with employee and
 * employer additions (catch-ups excluded) capped by IRC 415(c) and by pay.
 */
export function planContribution(i: PlanInput): PlanResult {
  const warnings: string[] = []
  const lim = deferralLimit(i.age, i.limits)
  const room = Math.max(0, lim.base + lim.catchUp - i.otherDeferrals)
  const deferral = Math.min(i.elected, room, i.pay)
  const capped = Math.max(0, i.elected - deferral)
  if (capped > 0.5)
    warnings.push(
      `The elected saving is above this year's limit by $${Math.round(capped).toLocaleString('en-US')}; the excess isn't contributed.`,
    )
  // The part above the base limit is catch-up.
  const catchUp = Math.max(0, deferral + i.otherDeferrals - lim.base) - Math.max(0, i.otherDeferrals - lim.base)
  let roth = deferral * i.rothShare
  if (i.rothCatchUpRuleInForce && catchUp > 0 && i.priorYearWages > i.limits.rothCatchUpWages) {
    // Catch-up must be Roth: move enough of the traditional share to Roth.
    roth = Math.max(roth, Math.min(deferral, catchUp))
    if (i.rothShare < 1)
      warnings.push('Catch-up contributions are Roth: last year’s wages were above the Roth catch-up threshold.')
  }
  const traditional = deferral - roth
  let employer = employerMatch(deferral, i.pay, i.match) + i.nonElective * i.pay
  const additions = deferral - catchUp + employer
  const cap = Math.min(i.limits.annualAdditions, i.pay)
  if (additions > cap) {
    const over = additions - cap
    employer = Math.max(0, employer - over)
    warnings.push('Employee and employer contributions together reach the annual additions limit.')
  }
  return { traditional, roth, employer, capped, warnings }
}

export interface IraInput {
  elected: number
  kind: 'traditional' | 'roth'
  age: number
  /** Taxable compensation (wages and net self-employment earnings): contributions can't exceed it (IRC 219(b)(1)(B)). */
  compensation: number
  magi: number
  status: FilingStatus
  /** The contributor is covered by a workplace plan this year; and whether the spouse is. */
  covered: boolean
  spouseCovered: boolean
  /** Contributions already made this year to the person's other IRAs (one limit across all IRAs). */
  otherIra: number
  limits: ContributionLimits
}

export interface IraResult {
  contributed: number
  /** For a traditional IRA, the deductible part. */
  deductible: number
  capped: number
  warnings: string[]
}

/**
 * The phase-out reduction (Pub 590-A worksheets 1-2 and 2-2): the limit times the share of the range not yet passed,
 * rounded up to $10, and at least $200 if not zero.
 */
export function phasedLimit(limit: number, magi: number, range: readonly [number, number]): number {
  const [lo, hi] = range
  if (magi <= lo) return limit
  if (magi >= hi) return 0
  const reduced = Math.ceil((limit * (hi - magi)) / (hi - lo) / 10) * 10
  return Math.min(limit, Math.max(200, reduced))
}

/**
 * An IRA contribution: one limit across the person's IRAs (IRC 219(b)(5), with the age-50 catch-up), no more than
 * compensation. A Roth IRA contribution phases out by MAGI (IRC 408A(c)(3)); contributions above eligibility are
 * flagged, not made — backdoor Roth is out of scope [D: OQ-BLD-12]. A traditional IRA contribution is always allowed;
 * its deduction phases out when the contributor (or the spouse) is covered by a workplace plan (IRC 219(g)).
 */
export function iraContribution(i: IraInput): IraResult {
  const warnings: string[] = []
  const limit = Math.max(
    0,
    Math.min(i.limits.ira + (i.age >= 50 ? i.limits.iraCatchUp : 0), i.compensation) - i.otherIra,
  )
  let allowed = limit
  if (i.kind === 'roth') {
    allowed = Math.min(
      limit,
      Math.max(
        0,
        phasedLimit(
          i.limits.ira + (i.age >= 50 ? i.limits.iraCatchUp : 0),
          i.magi,
          i.limits.rothIraPhaseout[i.status],
        ) - i.otherIra,
      ),
    )
    if (allowed < Math.min(i.elected, limit) - 0.5) {
      warnings.push(
        'Income is above the Roth IRA limit, so part or all of this contribution isn’t allowed. A backdoor Roth isn’t modeled.',
      )
    }
  }
  const contributed = Math.min(i.elected, allowed)
  const capped = Math.max(0, i.elected - contributed)
  if (capped > 0.5 && i.kind === 'traditional')
    warnings.push('The IRA contribution is above this year’s limit; the excess isn’t contributed.')
  let deductible = 0
  if (i.kind === 'traditional') {
    const range = i.covered
      ? i.limits.traditionalIraCovered[i.status]
      : i.spouseCovered && i.status === 'mfj'
        ? i.limits.traditionalIraSpouseCovered
        : null
    deductible = range ? Math.min(contributed, phasedLimit(limit + i.otherIra, i.magi, range)) : contributed
  }
  return { contributed, deductible, capped, warnings }
}

/** The HSA limit for the year's coverage, with the age-55 catch-up (IRC 223(b)), prorated by months covered. */
export function hsaLimit(family: boolean, age: number, monthsCovered: number, L: ContributionLimits): number {
  const yearly = (family ? L.hsaFamily : L.hsaSelf) + (age >= 55 ? L.hsaCatchUp55 : 0)
  return (yearly * Math.max(0, Math.min(12, monthsCovered))) / 12
}
