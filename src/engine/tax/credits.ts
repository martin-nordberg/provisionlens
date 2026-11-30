// Child tax credit and credit for other dependents [FR-TAX-10, D: OQ-TAX-1]. Source: IRC 24 as amended by P.L.
// 119-21 (OBBBA) sec. 70104; 2026 amounts from Rev. Proc. 2025-32 sec. 4.05;
// https://www.irs.gov/credits-deductions/individuals/child-tax-credit.
//   - $2,200 (2026) per qualifying child under 17 at the end of the year; $500 for each other dependent.
//   - Reduced by $50 for each $1,000, or part of $1,000, of modified AGI above $400,000 (joint) or $200,000.
//   - Nonrefundable up to the income tax; of what's left, the additional child tax credit refunds up to $1,700 per
//     qualifying child, limited to 15% of earned income above $2,500.
import { type FederalParams, type FilingStatus, federalRules } from '../rules/tables.ts'

export type ChildCreditInput = {
  status: FilingStatus
  magi: number
  /** Income tax the credit can offset (regular tax on ordinary income and capital gains; not the NIIT). */
  taxLiability: number
  /** Wages and net self-employment earnings. */
  earnedIncome: number
  /** Qualifying children under 17. */
  children: number
  /** Other dependents (older children, students). */
  otherDependents: number
}

export type ChildCreditResult = {
  /** The credit after the phase-out, before limits. */
  credit: number
  /** Taken against income tax. */
  nonrefundable: number
  /** Paid even without tax (additional child tax credit). */
  refundable: number
}

export function childTaxCredit(i: ChildCreditInput, params: FederalParams): ChildCreditResult {
  const r = federalRules.childTaxCredit
  const p = params.childTaxCredit
  const gross = i.children * p.perChild + i.otherDependents * r.otherDependent
  if (gross <= 0) return { credit: 0, nonrefundable: 0, refundable: 0 }
  const over = Math.max(0, i.magi - r.phaseoutStart[i.status])
  const reduction = Math.ceil(over / r.phaseoutStep - 1e-9) * r.phaseoutPerStep
  const credit = Math.max(0, gross - reduction)
  const nonrefundable = Math.min(credit, Math.max(0, i.taxLiability))
  // Schedule 8812 Part II-A: the unused credit, at most the refundable maximum per child and 15% of earnings over $2,500.
  const refundable = Math.min(
    credit - nonrefundable,
    i.children * p.refundableMax,
    r.refundableRate * Math.max(0, i.earnedIncome - r.earnedIncomeThreshold),
  )
  return { credit, nonrefundable, refundable }
}
