// Working-years deductions [FR-TAX-10, FR-BLD-11]. Sources in data/rules/irs/workingYears.json:
//   - student loan interest (IRC 221; Pub 970 ch. 4): up to $2,500 a return, phased out linearly over a MAGI range;
//   - self-employed health insurance (IRC 162(l); Form 7206): premiums, up to SE earnings less half the SE tax;
//   - qualified business income (IRC 199A as amended by OBBBA): 20% of QBI, at most 20% of taxable income less net
//     capital gain. Above the threshold the wage, property and specified-service limits apply; they aren't modeled,
//     so the result is flagged [D: OQ-BLD-34].
import type { FilingStatus } from '../rules/tables.ts'

export function studentLoanInterestDeduction(
  paid: number,
  magi: number,
  status: FilingStatus,
  p: { maxDeduction: number; phaseoutStart: Record<FilingStatus, number>; phaseoutRange: Record<FilingStatus, number> },
): number {
  const allowed = Math.min(Math.max(0, paid), p.maxDeduction)
  const fraction = Math.min(1, Math.max(0, magi - p.phaseoutStart[status]) / p.phaseoutRange[status])
  return allowed * (1 - fraction)
}

/** `seEarnings` is net SE profit; `halfSe` the deductible half of the SE tax. */
export function seHealthInsuranceDeduction(premiums: number, seEarnings: number, halfSe: number): number {
  return Math.min(Math.max(0, premiums), Math.max(0, seEarnings - halfSe))
}

export function qbiDeduction(i: {
  qualifiedIncome: number
  /** Taxable income before this deduction. */
  taxableBeforeQbi: number
  /** Net capital gain, including qualified dividends. */
  netCapitalGain: number
  rate: number
  threshold: number
}): { deduction: number; aboveThreshold: boolean } {
  const deduction = Math.max(
    0,
    Math.min(i.rate * Math.max(0, i.qualifiedIncome), i.rate * Math.max(0, i.taxableBeforeQbi - i.netCapitalGain)),
  )
  return { deduction, aboveThreshold: i.taxableBeforeQbi > i.threshold }
}
