import type { ContributionLimits, FilingStatus } from '../rules/tables.ts'
import { payrollTax } from '../tax/payroll.ts'
import { deferralLimit } from './contributions.ts'

// Self-employment [FR-BLD-8 to FR-BLD-11, D: OQ-BLD-13, D: OQ-BLD-34, D: OQ-BLD-35, D: OQ-BLD-37]: a sole proprietorship
// or single-member LLC owned by one adult. Self-employment tax is the payroll engine's (IRC 1401, 1402: 92.35% of net
// profit, the Social Security wage base shared with W-2 wages, half deductible under IRC 164(f)). Retirement plans
// follow IRS Pub 560: a SEP IRA or a solo 401(k), with employer contributions figured on net earnings (net profit less
// half the SE tax) at the self-employed rate, and employee deferrals sharing the 402(g) limit with any employer plan.
// Dollars.

/** One person's SE tax and its deductible half, with the wage base shared with their W-2 wages. */
export function selfEmploymentTax(
  netProfit: number,
  wages: number,
  taxableMax: number,
  status: FilingStatus,
): { seTax: number; halfSe: number } {
  if (netProfit <= 0) return { seTax: 0, halfSe: 0 }
  const r = payrollTax({ status, taxableMax, wagesByPerson: [wages], seByPerson: [netProfit] })
  return { seTax: r.seTax, halfSe: r.halfSe }
}

/** The self-employed rate for a plan rate (Pub 560, "Rate Table for Self-Employed"): 25% becomes 20%. */
export const selfEmployedRate = (planRate: number) => planRate / (1 + planRate)

/**
 * The most an owner can contribute as employer (Pub 560, "Deduction Worksheet for Self-Employed"): the self-employed
 * rate times net earnings (net profit less half the SE tax), with compensation capped by IRC 401(a)(17) and the total
 * by IRC 415(c).
 */
export function employerLimit(netProfit: number, halfSe: number, planRate: number, L: ContributionLimits): number {
  const net = Math.max(0, netProfit - halfSe)
  const rate = selfEmployedRate(planRate)
  return Math.min(rate * net, planRate * L.compensation, L.annualAdditions)
}

export interface SoloInput {
  netProfit: number
  halfSe: number
  age: number
  /** Deferrals already made this year to other employer plans: the 402(g) limit is per person. */
  otherDeferrals: number
  electedDeferral: number
  /** The employer contribution wanted, as a share of net earnings (at most the self-employed rate, 20%). */
  employerRate: number
  limits: ContributionLimits
}

/**
 * A solo 401(k) (Pub 560, "One-participant 401(k) plans"): employee deferrals up to the 402(g) limit with catch-up,
 * shared with other plans, and no more than net earnings; an employer contribution up to 20% of net earnings; the two
 * together (catch-up excluded) within IRC 415(c).
 */
export function soloContribution(i: SoloInput): { deferral: number; employer: number; capped: number } {
  const net = Math.max(0, i.netProfit - i.halfSe)
  const lim = deferralLimit(i.age, i.limits)
  const room = Math.max(0, lim.base + lim.catchUp - i.otherDeferrals)
  const deferral = Math.min(i.electedDeferral, room, net)
  const catchUp = Math.max(0, deferral + i.otherDeferrals - lim.base) - Math.max(0, i.otherDeferrals - lim.base)
  let employer = Math.min(
    Math.min(i.employerRate, selfEmployedRate(0.25)) * net,
    employerLimit(i.netProfit, i.halfSe, 0.25, i.limits),
  )
  employer = Math.max(0, Math.min(employer, i.limits.annualAdditions - (deferral - catchUp), net - deferral))
  return { deferral, employer, capped: Math.max(0, i.electedDeferral - deferral) }
}

/**
 * Qualified business income for the simple QBI deduction (IRC 199A; Treas. Reg. 1.199A-3(b)(1)(vi)): net profit less
 * the deductible half of SE tax, the self-employed health insurance deduction and the owner's retirement contributions.
 */
export function qualifiedBusinessIncome(
  netProfit: number,
  halfSe: number,
  healthInsurance: number,
  retirement: number,
): number {
  return Math.max(0, netProfit - halfSe - healthInsurance - retirement)
}

export interface SafeHarborInput {
  /** Last year's total tax (Form 1040's), and its AGI. */
  priorTax: number
  priorAgi: number
  /** This year's estimated total tax. */
  currentTax: number
  /** Withholding expected this year. */
  withholding: number
  status: FilingStatus
}

/**
 * Estimated tax payments that avoid the underpayment penalty (IRC 6654(d)(1)(B), (C)): the lesser of 90% of this year's
 * tax and 100% of last year's (110% when last year's AGI was above $150,000), less withholding, in four installments.
 * No payments are needed when less than $1,000 would be owed after withholding (IRC 6654(e)(1)).
 */
export function safeHarbor(i: SafeHarborInput): { required: number; perQuarter: number; needed: boolean } {
  const priorShare = i.priorAgi > 150_000 ? 1.1 : 1
  const required = Math.min(0.9 * i.currentTax, priorShare * i.priorTax)
  const due = Math.max(0, required - i.withholding)
  const needed = i.currentTax - i.withholding >= 1_000
  return { required, perQuarter: needed ? due / 4 : 0, needed }
}
