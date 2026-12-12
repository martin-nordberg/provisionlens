// A non-qualified deferred annuity's withdrawals [FR-RET-10, FR-TAX-14]. Gains come out first (IRC 72(e)(2)(B)): a
// withdrawal is taxable up to the contract's gain (its value less the investment in the contract), and only what's
// beyond the gain returns basis, tax-free. The taxable part is ordinary income and net investment income
// (IRC 1411(c)(1)(A)(i)), with a 10% additional tax before 59½ (IRC 72(q)); rules in data/rules/irs/annuities.json.
import { annuityRules } from '../rules/tables.ts'

/** The contract's gain: what a withdrawal is taxed on first. */
export function annuityGain(value: number, basis: number): number {
  return Math.max(0, value - basis)
}

/** The taxable part of withdrawing `amount` from a contract worth `value` with basis `basis` (gains first). */
export function taxablePart(amount: number, value: number, basis: number): number {
  return Math.max(0, Math.min(amount, annuityGain(value, basis)))
}

/** The additional tax rate for an owner of `age` in the year (none from 59½, IRC 72(q)(2)(A)). */
export function additionalTaxRate(age: number): number {
  return age < annuityRules.earlyAge ? annuityRules.additionalTaxRate : 0
}

export type AnnuityWithdrawal = { amount: number; gain: number; basis: number }

/** Takes `amount` out of the account (gains first), lowering its basis by the part beyond the gain. */
export function withdrawDeferredAnnuity(a: { balance: number; basis: number }, amount: number): AnnuityWithdrawal {
  const take = Math.max(0, Math.min(amount, a.balance))
  const gain = taxablePart(take, a.balance, a.basis)
  const basis = take - gain
  a.balance -= take
  a.basis = Math.max(0, a.basis - basis)
  return { amount: take, gain, basis }
}
