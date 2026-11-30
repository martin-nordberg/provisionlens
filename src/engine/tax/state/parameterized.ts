// The parameterized state income tax model [FR-TAX-9, D: OQ-TAX-4]. Every state starts from federal AGI and
// subtracts its exclusions (taxable Social Security, retirement income per person, an age-65 deduction per person,
// a share of long-term gains), then a deduction, then applies its rates. The deduction and the rates can be
// replaced by a state's code hooks for quirks (South Carolina's phased-out deduction and rate formula, ./sc.ts).
import type { FilingStatus } from '../../rules/tables.ts'
import { bracketTax } from '../federal.ts'

export type StateParams = {
  socialSecurityExempt: boolean
  /** Retirement income (IRA, 401(k), pension and annuity distributions) excluded per person. */
  retirementDeduction: { under65: number; age65: number }
  /** Deduction per person 65 or older at the end of the year. */
  age65Deduction: number
  /** The age-65 deduction is reduced by the retirement deduction taken (South Carolina). */
  age65ReducedByRetirement: boolean
  /** Share of net long-term capital gain excluded. */
  capitalGainDeductionRate: number
  /** Contributions to the state's 529 plan subtracted: all of them, up to an amount, or none. */
  plan529Deduction?: 'full' | number
  /** Progressive rates, when the state has no rate hook. */
  brackets?: Record<FilingStatus, [number, number][]>
  /** Standard deduction, when the state has no deduction hook. */
  standardDeduction?: Record<FilingStatus, number>
}

export type StateTaxResult = {
  subtractions: number
  /** The state's deduction (standard, or a hook's). */
  deduction: number
  taxableIncome: number
  tax: number
}

/** A year's state tax given federal AGI, taxable Social Security, long-term gain and each person's retirement income. */
export type StateEvaluator = (
  federalAgi: number,
  taxableSocialSecurity: number,
  ltcg: number,
  retirementIncome: [number, number],
  out?: StateTaxResult,
) => StateTaxResult

/** Amounts for the year besides income: contributions the state lets you deduct. */
export type StateYearExtras = { contributions529?: number }

export type StateHooks<P extends StateParams> = {
  deduction?: (agi: number, status: FilingStatus, params: P) => number
  tax?: (taxableIncome: number, status: FilingStatus, params: P) => number
}

export function parameterizedEvaluator<P extends StateParams>(
  params: P,
  status: FilingStatus,
  is65: [boolean, boolean],
  hooks: StateHooks<P> = {},
  extras: StateYearExtras = {},
): StateEvaluator {
  const p = params
  const c529 = Math.max(0, extras.contributions529 ?? 0)
  const plan529 = p.plan529Deduction === 'full' ? c529 : Math.min(c529, p.plan529Deduction ?? 0)
  return (agi, tss, ltcg, ret, out) => {
    let personal = 0
    for (let k = 0; k < 2; k++) {
      const cap = is65[k] ? p.retirementDeduction.age65 : p.retirementDeduction.under65
      const retirement = Math.min(Math.max(0, ret[k]!), cap)
      personal += retirement
      if (is65[k]) personal += Math.max(0, p.age65Deduction - (p.age65ReducedByRetirement ? retirement : 0))
    }
    const subtractions =
      (p.socialSecurityExempt ? tss : 0) + p.capitalGainDeductionRate * Math.max(0, ltcg) + personal + plan529
    const deduction = hooks.deduction ? hooks.deduction(agi, status, p) : (p.standardDeduction?.[status] ?? 0)
    const taxableIncome = Math.max(0, agi - subtractions - deduction)
    const tax = hooks.tax
      ? hooks.tax(taxableIncome, status, p)
      : Math.max(0, bracketTax(taxableIncome, p.brackets?.[status] ?? [[0, 0]]))
    const o = out ?? ({} as StateTaxResult)
    o.subtractions = subtractions
    o.deduction = deduction
    o.taxableIncome = taxableIncome
    o.tax = tax
    return o
  }
}

/** A state's tax rules, as the engine sees them. */
export type StateTaxModel = {
  code: string
  name: string
  /** Latest rule table year (null for a state without income tax). */
  latestYear: number | null
  /** Whether individuals pay personal property tax on vehicles and other property here [FR-TAX-13]. */
  leviesPersonalProperty: boolean
  /** The year's evaluator; `priceFactor` projects indexed amounts past the latest table. */
  evaluator(
    year: number,
    status: FilingStatus,
    is65: [boolean, boolean],
    priceFactor: number,
    extras?: StateYearExtras,
  ): StateEvaluator
  /** The year's parameters, for explanations (null without income tax). */
  params(year: number, priceFactor: number): StateParams | null
}

const ZERO: StateEvaluator = (_agi, _tss, _ltcg, _ret, out) => {
  const o = out ?? ({} as StateTaxResult)
  o.subtractions = 0
  o.deduction = 0
  o.taxableIncome = 0
  o.tax = 0
  return o
}

/** A state that taxes none of the income the engine models. */
export function noIncomeTax(code: string, name: string, leviesPersonalProperty: boolean): StateTaxModel {
  return { code, name, latestYear: null, leviesPersonalProperty, evaluator: () => ZERO, params: () => null }
}
