// South Carolina individual income tax [§3.7] behind the state interface. Act 110 of 2026 (H.4216): federal AGI is
// the starting point, the SC income adjusted deduction (SCIAD) replaces the federal standard deduction, and rates are
// 1.99% to $30,000 and 5.21% minus $966 above. Subtractions from existing law: taxable Social Security (12-6-1120),
// the retirement income deduction and age-65 deduction (12-6-1170), and 44% of net long-term capital gain
// (12-6-1150). The SCIAD and the rate formula are code hooks on the parameterized model.
import { type FilingStatus, scRules } from '../../rules/tables.ts'
import {
  parameterizedEvaluator,
  type StateEvaluator,
  type StateTaxModel,
  type StateTaxResult,
} from './parameterized.ts'

export type ScParams = ReturnType<typeof scRules.params>['value']

export function scIncomeAdjustedDeduction(agi: number, status: FilingStatus, s: ScParams['sciad']) {
  const fraction = Math.max(0, agi - s.phaseoutStart[status]) / s.phaseoutDenominator[status]
  if (fraction >= 1) return 0
  // Reductions are rounded to the next lowest ten dollars (Act 110 sec. 3).
  const reduction = Math.floor((s.amount[status] * fraction) / 10) * 10
  return s.amount[status] - reduction
}

const hooks = {
  deduction: (agi: number, status: FilingStatus, p: ScParams) => scIncomeAdjustedDeduction(agi, status, p.sciad),
  tax: (taxableIncome: number, _status: FilingStatus, p: ScParams) => {
    const r = p.rates
    return Math.max(
      0,
      taxableIncome < r.bracket ? taxableIncome * r.lowRate : taxableIncome * r.highRate - r.highSubtract,
    )
  },
}

/** Per-year SC evaluator for the withdrawal solver; writes into `out` when given. */
export function scEvaluator(status: FilingStatus, is65: [boolean, boolean], p: ScParams): StateEvaluator {
  return parameterizedEvaluator(p, status, is65, hooks)
}

export type ScTaxInput = {
  year: number
  status: FilingStatus
  priceFactor: number
  federalAgi: number
  taxableSocialSecurity: number
  ltcg: number
  /** Per person: qualified retirement income (IRA/401(k)/annuity distributions) and whether 65+ at year end. */
  people: { retirementIncome: number; is65: boolean }[]
}

export function scTax(i: ScTaxInput, params?: ScParams): StateTaxResult {
  const p = params ?? scRules.params(i.year, i.priceFactor).value
  const a = i.people[0]
  const b = i.people[1]
  return scEvaluator(i.status, [a?.is65 ?? false, b?.is65 ?? false], p)(i.federalAgi, i.taxableSocialSecurity, i.ltcg, [
    a?.retirementIncome ?? 0,
    b?.retirementIncome ?? 0,
  ])
}

export const southCarolina: StateTaxModel = {
  code: 'SC',
  name: 'South Carolina',
  latestYear: scRules.latestYear,
  evaluator: (year, status, is65, priceFactor) => scEvaluator(status, is65, scRules.params(year, priceFactor).value),
  params: (year, priceFactor) => scRules.params(year, priceFactor).value,
}
