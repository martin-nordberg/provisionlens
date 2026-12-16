import { earlyDistributionRules as rules } from '../rules/tables.ts'
import type { SolverKind } from '../withdraw/solver.ts'

// The 10% additional tax on early distributions from retirement accounts [FR-TAX-15]: IRC 72(t), with the exceptions
// a plan models; rules in data/rules/irs/earlyDistributions.json. (A deferred annuity's is IRC 72(q), in
// deferredAnnuity.ts.)

export type EarlyAccount = {
  kind: SolverKind
  /** A 401(k): leaving work at 55 or later frees it (IRC 72(t)(2)(A)(v)); an IRA isn't. */
  employerPlan?: boolean
  /** Taken over at a spouse's death: the survivor draws as a beneficiary (IRC 72(t)(2)(A)(ii)). */
  tookOver?: boolean
}

export type EarlyOwner = {
  /** Age at the end of the year (year less birth year). */
  age: number
  birthYear: number
  /** The year the owner leaves work; null while working with no planned retirement. */
  leftWorkYear: number | null
}

/** Whether the owner is under 59½ in `year` (by age at year end, as the deferred annuity's rule). */
export function beforeEarlyAge(owner: EarlyOwner): boolean {
  return owner.age < rules.earlyAge
}

/**
 * The additional tax rate on the taxable part of a withdrawal from `account` in `year`: a traditional account's
 * whole withdrawal, a Roth's earnings [FR-TAX-15]. Zero from 59½, for inherited accounts, for an account taken over
 * at a spouse's death, and for a 401(k) once its owner left work in or after the year they turned 55.
 */
export function earlyDistributionRate(account: EarlyAccount, owner: EarlyOwner, year: number): number {
  if (account.kind !== 'traditional' && account.kind !== 'roth') return 0
  if (account.tookOver || !beforeEarlyAge(owner)) return 0
  const left = owner.leftWorkYear
  if (account.employerPlan && left !== null && left <= year && left - owner.birthYear >= rules.separationAge) return 0
  return rules.additionalTaxRate
}

/**
 * Splits a Roth withdrawal into contributions (first) and earnings, lowering the account's earnings by the part
 * drawn from them. Returns the earnings drawn [FR-TAX-15].
 */
export function drawRoth(a: { balance: number; earnings?: number }, amount: number): number {
  const earnings = Math.max(0, a.earnings ?? 0)
  const basis = Math.max(0, a.balance - earnings)
  const earned = Math.max(0, Math.min(amount, a.balance) - basis)
  a.balance -= amount
  a.earnings = earnings - earned
  return earned
}
