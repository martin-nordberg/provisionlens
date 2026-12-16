// Federal income and payroll tax for one household-year [§3.7, FR-TAX-1, FR-TAX-2, FR-TAX-4].
// Sources: Rev. Proc. 2025-32 (2026 amounts); Pub 915 (taxation of benefits); P.L. 119-21 sec. 70103 (senior
// deduction); IRC 1411 (NIIT); IRC 1401/3101 (SE and FICA); itemized deductions in ./itemized.ts.
import {
  type FederalParams,
  type FilingStatus,
  federalRules,
  premiumTaxCreditRules,
  workingYearsRules,
} from '../rules/tables.ts'
import { childTaxCredit } from './credits.ts'
import { qbiDeduction, seHealthInsuranceDeduction, studentLoanInterestDeduction } from './deductions.ts'
import { type ItemizedInput, type ItemizedResult, itemizedDeduction, NO_ITEMIZED } from './itemized.ts'
import { payrollTax } from './payroll.ts'
import { premiumTaxCredit } from './premiumTaxCredit.ts'

export type FederalTaxInput = {
  year: number
  status: FilingStatus
  /** Ratio of the price level in `year` to that of the latest table year (for projected thresholds). */
  priceFactor: number
  /** Number of filers aged 65 or older at the end of the year (0-2). */
  count65: number
  /** OASDI taxable maximum for the year (payroll tax cap). */
  taxableMax: number
  /** W-2 wages per earner (FICA applies per person). */
  wagesByPerson: number[]
  /** Net self-employment profit per earner. */
  seByPerson: number[]
  /** Ordinary income other than wages/SE: IRA and 401(k) distributions, conversions, taxable annuity, etc. */
  ordinary: number
  /** Taxable interest and net rental income (ordinary, and also net investment income). */
  investmentOrdinary: number
  qualifiedDividends: number
  /** Net long-term capital gain (losses are ignored). */
  ltcg: number
  taxExemptInterest: number
  /** Gross Social Security benefits received in the year. */
  socialSecurity: number
  /** Traditional 401(k) deferrals per person: not income-tax wages, still FICA wages [FR-TAX-10]. */
  preTax401kByPerson?: number[]
  /** Section 125 deductions per person (premiums, HSA through payroll): neither income-tax nor FICA wages. */
  section125ByPerson?: number[]
  /** Student loan interest paid (deductible up to $2,500, phased out by MAGI). */
  studentLoanInterest?: number
  /** Self-employed health insurance premiums (deductible up to SE earnings less half the SE tax). */
  seHealthInsurance?: number
  /** Qualified business income, for the simple QBI deduction [D: OQ-BLD-34]. */
  qualifiedBusinessIncome?: number
  /** Marketplace coverage, for the premium tax credit [FR-RET-6]. */
  marketplace?: { householdSize: number; benchmarkByMonth: number[]; premiumByMonth: number[] }
  /** Qualifying children under 17 and other dependents, for the child tax credit [FR-TAX-10]. */
  dependents?: { children: number; others: number }
  /** Itemizable amounts other than state income tax [FR-TAX-6]. */
  itemized?: ItemizedInput
  /**
   * State income tax for the year given federal AGI and taxable Social Security (SC starts from AGI, so this does
   * not depend on the federal deduction). Called on every evaluation; its value is reported as `stateTax`.
   */
  stateIncomeTax?: (agi: number, taxableSocialSecurity: number) => number
}

export type FederalTaxResult = {
  agi: number
  /** MAGI for IRMAA: AGI plus tax-exempt interest. */
  magi: number
  provisionalIncome: number
  taxableSocialSecurity: number
  /** Deduction used: the larger of standard (with 65+ additions) and itemized, plus the senior deduction. */
  deduction: number
  seniorDeduction: number
  /** Above-the-line: student loan interest and self-employed health insurance deducted. */
  studentLoanInterest: number
  seHealthInsurance: number
  /** Qualified business income deduction, and whether income was above the threshold where its limits apply. */
  qbiDeduction: number
  qbiAboveThreshold: boolean
  /** Itemized deductions after limits (0 when none), and whether they beat the standard deduction. */
  itemized: number
  itemizing: boolean
  /** From `stateIncomeTax` (0 when not given). */
  stateTax: number
  taxableIncome: number
  ordinaryTaxable: number
  ordinaryTax: number
  capitalGainsTax: number
  niit: number
  /** Child tax credit and credit for other dependents taken against income tax. */
  childCredit: number
  /** The refundable part (additional child tax credit), which lowers the total even below zero income tax. */
  refundableCredit: number
  /** After nonrefundable credits. */
  incomeTax: number
  /** Employee FICA plus SE tax plus additional Medicare tax. */
  payrollTax: number
  /** The self-employment tax alone (part of payrollTax) [FR-BLD-9]. */
  seTax: number
  /** Premium tax credit for marketplace coverage (refundable). */
  premiumTaxCredit: number
  /** Income tax plus payroll tax, less the refundable credits. */
  total: number
  /** Marginal ordinary rate at the final taxable income. */
  marginalRate: number
}

/** Taxable portion of Social Security benefits (Pub 915 worksheet 1). */
export function taxableSocialSecurity(ss: number, otherIncome: number, status: FilingStatus): number {
  if (ss <= 0) return 0
  const [base1, base2] = federalRules.ssTaxation[status]
  const pi = otherIncome + ss / 2
  if (pi <= base1) return 0
  const { first, second } = federalRules.ssInclusion
  if (pi <= base2) return Math.min(first * ss, first * (pi - base1))
  return Math.min(second * ss, second * (pi - base2) + Math.min(first * ss, first * (base2 - base1)))
}

export function bracketTax(taxable: number, brackets: [number, number][]): number {
  let tax = 0
  for (let i = 0; i < brackets.length; i++) {
    const [lo, rate] = brackets[i]!
    const hi = i + 1 < brackets.length ? brackets[i + 1]![0] : Number.POSITIVE_INFINITY
    if (taxable <= lo) break
    tax += (Math.min(taxable, hi) - lo) * rate
  }
  return tax
}

export function marginalRate(taxable: number, brackets: [number, number][]): number {
  let rate = brackets[0]![1]
  for (const [lo, r] of brackets) if (taxable > lo) rate = r
  return rate
}

/**
 * Top of the bracket with the given statutory rate (taxable-income terms). `rateShift` is the future-tax add-on
 * already in `brackets`, so "the 22% bracket" still names the same bracket when rates are raised.
 */
export function bracketTop(rate: number, brackets: [number, number][], rateShift = 0): number {
  const i = brackets.findIndex(([, r]) => Math.abs(r - rateShift - rate) < 1e-9)
  if (i < 0 || i + 1 >= brackets.length) return Number.POSITIVE_INFINITY
  return brackets[i + 1]![0]
}

export function seniorDeduction(year: number, count65: number, magi: number, status: FilingStatus): number {
  const sd = federalRules.seniorDeduction
  if (year < sd.firstYear || year > sd.lastYear || count65 <= 0) return 0
  const reduction = sd.phaseoutRate * Math.max(0, magi - sd.phaseoutStart[status])
  return count65 * Math.max(0, sd.amount - reduction)
}

/**
 * Evaluates tax for extra income; writes into `out` when given (to avoid allocation in hot loops). `extraNii` is the
 * part of `extraOrdinary` that is also net investment income, such as a deferred annuity's gain [FR-TAX-14].
 */
export type FederalEvaluator = (
  extraOrdinary: number,
  extraLtcg: number,
  out?: FederalTaxResult,
  extraNii?: number,
) => FederalTaxResult

/**
 * Precomputes everything in a household-year that does not depend on discretionary withdrawals, and returns a
 * function of the extra ordinary income and long-term gain. The withdrawal solver calls it many times a year.
 */
export function federalEvaluator(i: FederalTaxInput, params?: FederalParams): FederalEvaluator {
  const fp = params ?? federalRules.params(i.year, i.priceFactor).value
  const st = i.status
  const brackets = fp.brackets[st]
  const [zeroTop, fifteenTop] = fp.ltcg[st]
  let wages = 0
  for (const w of i.wagesByPerson) wages += w
  // Income-tax wages leave out 401(k) deferrals and Section 125 deductions.
  if (i.preTax401kByPerson) for (const x of i.preTax401kByPerson) wages -= x
  if (i.section125ByPerson) for (const x of i.section125ByPerson) wages -= x
  let se = 0
  for (const x of i.seByPerson) se += x
  const pay = payrollTax(i)
  const seHealth = i.seHealthInsurance ? seHealthInsuranceDeduction(i.seHealthInsurance, se, pay.halfSe) : 0
  const sliRules = i.studentLoanInterest ? workingYearsRules.studentLoanInterest(i.year, i.priceFactor).value : null
  const qbiRules = i.qualifiedBusinessIncome ? workingYearsRules.qbi(i.year, i.priceFactor).value : null
  const ptcRules = i.marketplace ? premiumTaxCreditRules.params(i.year, i.priceFactor).value : null
  const baseDeduction = fp.standardDeduction[st] + fp.additional65[st] * i.count65
  const topBracketStart = brackets[brackets.length - 1]![0]
  const itemizedScratch = {} as ItemizedResult
  const niitRate = federalRules.niit.rate
  const niitThreshold = federalRules.niit.threshold[st]
  const fixedAgi = wages + se - pay.halfSe - seHealth + i.ordinary + i.investmentOrdinary + i.qualifiedDividends
  const dependents = i.dependents
  const earned = wages + se * federalRules.payroll.seNetFactor
  return (extraOrdinary, extraLtcg, out, extraNii = 0) => {
    const pref = i.qualifiedDividends + Math.max(0, i.ltcg + extraLtcg)
    const agiExSs = fixedAgi + extraOrdinary + Math.max(0, i.ltcg + extraLtcg)
    const taxableSs = taxableSocialSecurity(i.socialSecurity, agiExSs + i.taxExemptInterest, st)
    // Student loan interest phases out by MAGI before the deduction (Pub 970 worksheet; taxable Social Security is
    // taken before it, a simplification).
    const sli = sliRules ? studentLoanInterestDeduction(i.studentLoanInterest!, agiExSs + taxableSs, st, sliRules) : 0
    const agi = agiExSs + taxableSs - sli
    // IRMAA's MAGI adds tax-exempt interest (42 USC 1395r(i)(4)(A)). NIIT (IRC 1411(d)), the senior deduction
    // (P.L. 119-21 sec. 70103), the SALT cap's phase-down (IRC 164(b)(7)(B)) and the child tax credit (IRC 24(b)(1))
    // add only the foreign exclusions of IRC 911, 931 and 933, which aren't modeled: their MAGI is AGI.
    const magi = agi + i.taxExemptInterest
    const taxMagi = agi
    const senior = seniorDeduction(i.year, i.count65, taxMagi, st)
    const stateTax = i.stateIncomeTax ? i.stateIncomeTax(agi, taxableSs) : 0
    const itemized =
      i.itemized || stateTax > 0
        ? itemizedDeduction(
            i.year,
            agi,
            taxMagi,
            stateTax,
            i.itemized ?? NO_ITEMIZED,
            topBracketStart,
            senior,
            itemizedScratch,
          ).total
        : 0
    const itemizing = itemized > baseDeduction
    const deduction = (itemizing ? itemized : baseDeduction) + senior
    const qbi = qbiRules
      ? qbiDeduction({
          qualifiedIncome: i.qualifiedBusinessIncome!,
          taxableBeforeQbi: Math.max(0, agi - deduction),
          netCapitalGain: pref,
          rate: qbiRules.rate,
          threshold: qbiRules.threshold[st],
        })
      : null
    const taxableIncome = Math.max(0, agi - deduction - (qbi?.deduction ?? 0))
    const prefTaxable = Math.min(pref, taxableIncome)
    const ordinaryTaxable = taxableIncome - prefTaxable
    const ordinaryTax = bracketTax(ordinaryTaxable, brackets)
    const at0 = Math.max(0, Math.min(taxableIncome, zeroTop) - ordinaryTaxable)
    const at15 = Math.max(0, Math.min(taxableIncome, fifteenTop) - Math.max(ordinaryTaxable, zeroTop))
    const at20 = Math.max(0, prefTaxable - at0 - at15)
    const capitalGainsTax = fp.ltcgRates[1] * at15 + fp.ltcgRates[2] * at20
    // Annuities are net investment income (IRC 1411(c)(1)(A)(i)), other than qualified plans' (1411(c)(5)).
    const nii = i.investmentOrdinary + extraNii + pref
    const niit = niitRate * Math.max(0, Math.min(nii, taxMagi - niitThreshold))
    let childCredit = 0
    let refundableCredit = 0
    if (dependents && (dependents.children > 0 || dependents.others > 0)) {
      const c = childTaxCredit(
        {
          status: st,
          magi: taxMagi,
          taxLiability: ordinaryTax + capitalGainsTax,
          earnedIncome: earned,
          children: dependents.children,
          otherDependents: dependents.others,
        },
        fp,
      )
      childCredit = c.nonrefundable
      refundableCredit = c.refundable
    }
    const incomeTax = ordinaryTax + capitalGainsTax + niit - childCredit
    // ACA modified AGI adds back untaxed Social Security (IRC 36B(d)(2)(B)).
    const ptc = ptcRules
      ? premiumTaxCredit(
          {
            magi: magi + i.socialSecurity - taxableSs,
            householdSize: i.marketplace!.householdSize,
            benchmarkByMonth: i.marketplace!.benchmarkByMonth,
            premiumByMonth: i.marketplace!.premiumByMonth,
          },
          ptcRules,
        )
      : 0
    const r = out ?? ({} as FederalTaxResult)
    r.agi = agi
    r.magi = magi
    r.provisionalIncome = agiExSs + i.taxExemptInterest + i.socialSecurity / 2
    r.taxableSocialSecurity = taxableSs
    r.deduction = deduction
    r.seniorDeduction = senior
    r.studentLoanInterest = sli
    r.seHealthInsurance = seHealth
    r.qbiDeduction = qbi?.deduction ?? 0
    r.qbiAboveThreshold = qbi?.aboveThreshold ?? false
    r.itemized = itemized
    r.itemizing = itemizing
    r.stateTax = stateTax
    r.taxableIncome = taxableIncome
    r.ordinaryTaxable = ordinaryTaxable
    r.ordinaryTax = ordinaryTax
    r.capitalGainsTax = capitalGainsTax
    r.niit = niit
    r.childCredit = childCredit
    r.refundableCredit = refundableCredit
    r.incomeTax = incomeTax
    r.payrollTax = pay.tax
    r.seTax = pay.seTax
    r.premiumTaxCredit = ptc
    r.total = incomeTax + pay.tax - refundableCredit - ptc
    r.marginalRate = out ? 0 : marginalRate(ordinaryTaxable, brackets)
    return r
  }
}

export function federalTax(i: FederalTaxInput, params?: FederalParams): FederalTaxResult {
  return federalEvaluator(i, params)(0, 0)
}

export function emptyFederalInput(year: number, status: FilingStatus): FederalTaxInput {
  return {
    year,
    status,
    priceFactor: 1,
    count65: 0,
    taxableMax: 0,
    wagesByPerson: [],
    seByPerson: [],
    ordinary: 0,
    investmentOrdinary: 0,
    qualifiedDividends: 0,
    ltcg: 0,
    taxExemptInterest: 0,
    socialSecurity: 0,
  }
}
