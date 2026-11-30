// Premium tax credit [FR-RET-6, FR-TAX-10, D: OQ-TAX-1]. Source: IRC 36B; Rev. Proc. 2025-25 (2026 applicable
// percentages); HHS poverty guidelines; Form 8962 instructions. The credit for a covered month is the benchmark
// (second-lowest-cost silver) premium less one twelfth of the required contribution, never more than the premium
// paid; the contribution is the applicable percentage of modified AGI. Within each income band the percentage rises
// linearly. Above 400% of the poverty line there is no credit.
import type { premiumTaxCreditRules } from '../rules/tables.ts'

type Params = ReturnType<typeof premiumTaxCreditRules.params>['value']

/** The household's income as a percentage of the poverty line for its size. */
export function povertyPercent(magi: number, householdSize: number, p: Params): number {
  const line = p.povertyLine.base + p.povertyLine.perPerson * Math.max(0, householdSize - 1)
  return (magi / line) * 100
}

/** The applicable percentage at an income (percent of the poverty line); null above the limit. */
export function applicablePercentage(percentOfPoverty: number, p: Params): number | null {
  if (percentOfPoverty > p.maxPovertyPercent) return null
  const t = p.applicablePercentage
  if (percentOfPoverty <= t[0]![0]) return t[0]![1]
  for (let k = 1; k < t.length; k++) {
    const [x1, y1] = t[k]!
    const [x0, y0] = t[k - 1]!
    if (percentOfPoverty <= x1 && x1 > x0) return y0 + ((y1 - y0) * (percentOfPoverty - x0)) / (x1 - x0)
    if (percentOfPoverty < x1) return y0
  }
  return t.at(-1)![1]
}

export type PremiumTaxCreditInput = {
  /** Modified AGI: AGI plus tax-exempt interest and untaxed Social Security. */
  magi: number
  householdSize: number
  /** Benchmark premium for each month with marketplace coverage (12 entries; 0 when not covered). */
  benchmarkByMonth: readonly number[]
  /** Premium actually paid for each month. */
  premiumByMonth: readonly number[]
}

export function premiumTaxCredit(i: PremiumTaxCreditInput, p: Params): number {
  const pct = applicablePercentage(povertyPercent(i.magi, i.householdSize, p), p)
  if (pct === null) return 0
  const contribution = (pct * i.magi) / 12
  let credit = 0
  for (let m = 0; m < 12; m++) {
    const bench = i.benchmarkByMonth[m] ?? 0
    if (bench <= 0) continue
    credit += Math.min(i.premiumByMonth[m] ?? 0, Math.max(0, bench - contribution))
  }
  return credit
}
