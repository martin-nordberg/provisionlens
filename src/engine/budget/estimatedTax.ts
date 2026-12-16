import { type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import { centsToDollars, dollarsToCents } from '../money/index.ts'
import { type FilingStatus, federalRules, ssaRules } from '../rules/tables.ts'
import { emptyFederalInput, type FederalTaxInput, federalTax } from '../tax/federal.ts'
import { isSupportedState, stateModel } from '../tax/state/index.ts'
import type { Occurrence } from './expand.ts'

// The estimated tax for the budget year [FR-BUD-25, FR-TAX-12, D: OQ-BUD-12]: taxes in the budget are the user's,
// usually from pay stubs; beside them, the tax engine estimates the year's federal and state income tax and payroll tax
// from the budget's income and deductions, and the likely refund or amount owed. Budget amounts are cents; the tax
// engine works in dollars, so amounts cross at the money boundary (NFR-ARCH-12). The estimate uses the year's tables,
// or the latest table projected by inflation.

export interface TaxHousehold {
  status: FilingStatus
  /** Birth years of Person 1 and Person 2 (if any), for the 65-and-older amounts. */
  birthYears: number[]
  /** The state of residence (a supported one), or undefined to leave state tax out. */
  state?: string
  dependents?: { children: number; others: number }
}

export interface BudgetTaxEstimate {
  year: number
  /** Estimated income taxes and payroll taxes for the year (cents). */
  federalIncomeTax: number
  stateIncomeTax: number
  payrollTax: number
  /** What the budget pays toward each: withholding and estimated payments (cents). */
  federalPaid: number
  statePaid: number
  payrollPaid: number
  /** Paid less estimated: positive is a likely refund, negative an amount owed (cents). */
  federalBalance: number
  stateBalance: number
  payrollBalance: number
  itemizing: boolean
  /** The estimate's AGI, in dollars. */
  agi: number
}

/**
 * The year's estimate from a budget's occurrences, by each account's role tax meaning. Wages, self-employment income
 * and business expenses go to their account's owner (Person 1 when joint or unset).
 */
export function estimateBudgetTax(
  year: number,
  occurrences: readonly Occurrence[],
  roleOf: (acctId: string) => string | undefined,
  ownerOf: (acctId: string) => 0 | 1,
  hh: TaxHousehold,
  inflation: number,
): BudgetTaxEstimate {
  const factor = (latest: number) => (year > latest ? (1 + inflation) ** (year - latest) : 1)
  const fedFactor = factor(federalRules.latestYear)
  const input: FederalTaxInput = {
    ...emptyFederalInput(year, hh.status),
    priceFactor: fedFactor,
    count65: hh.birthYears.filter((b) => year - b >= 65).length,
    taxableMax:
      ssaRules.taxableMax(year) ??
      (ssaRules.taxableMax(ssaRules.latestTaxableMaxYear) ?? 0) * factor(ssaRules.latestTaxableMaxYear),
    wagesByPerson: [0, 0],
    seByPerson: [0, 0],
    studentLoanInterest: 0,
    seHealthInsurance: 0,
    itemized: { propertyTax: 0, mortgageInterest: 0, medical: 0, charity: 0 },
    ...(hh.dependents ? { dependents: hh.dependents } : {}),
  }
  const it = input.itemized!
  let federalPaid = 0
  let statePaid = 0
  let payrollPaid = 0
  for (const o of occurrences) {
    if (!o.acctId) continue
    const role = roleOf(o.acctId)
    const def = role ? roleCatalog[role as RoleId] : undefined
    if (!def) continue
    const d = centsToDollars(o.amount)
    switch (def.tax) {
      case 'wages':
        input.wagesByPerson[ownerOf(o.acctId)]! += d
        break
      case 'self-employment-income':
        input.seByPerson[ownerOf(o.acctId)]! += d
        break
      case 'business-expense':
        // Business costs come off the owner's self-employment income: the tax is on net profit (Schedule C). A loss
        // offsets other income and owes no SE tax [test coverage review 2026-12-16, T2].
        input.seByPerson[ownerOf(o.acctId)]! -= d
        break
      case 'interest':
        input.investmentOrdinary += d
        break
      case 'dividends':
        input.qualifiedDividends += d
        break
      case 'capital-gains':
        input.ltcg += d
        break
      case 'social-security-benefits':
        input.socialSecurity += d
        break
      case 'pension':
      case 'taxable-other':
        input.ordinary += d
        break
      case 'withheld-federal':
      case 'estimated-federal':
        federalPaid += o.amount
        break
      case 'withheld-state':
      case 'estimated-state':
        statePaid += o.amount
        break
      case 'social-security-tax':
      case 'medicare-tax':
      case 'self-employment-tax':
        payrollPaid += o.amount
        break
      case 'itemized-deduction':
        if (role === 'charitable-giving') it.charity += d
        else if (role === 'mortgage-interest') it.mortgageInterest += d
        else if (role === 'property-tax' || role === 'personal-property-tax') it.propertyTax += d
        else it.medical += d
        break
      case 'above-the-line-deduction':
        if (role === 'student-loan-interest') input.studentLoanInterest! += d
        else input.seHealthInsurance! += d
        break
      default:
        break
    }
  }
  if (hh.state && isSupportedState(hh.state)) {
    const m = stateModel(hh.state)
    const is65: [boolean, boolean] = [year - (hh.birthYears[0] ?? year) >= 65, year - (hh.birthYears[1] ?? year) >= 65]
    const evaluate = m.evaluator(year, hh.status, is65, factor(m.latestYear ?? year))
    input.stateIncomeTax = (agi, tss) => evaluate(agi, tss, input.ltcg, [input.ordinary, 0]).tax
  }
  const r = federalTax(input)
  const federalIncomeTax = dollarsToCents(r.incomeTax)
  const stateIncomeTax = dollarsToCents(r.stateTax)
  const payrollTax = dollarsToCents(r.payrollTax)
  return {
    year,
    federalIncomeTax,
    stateIncomeTax,
    payrollTax,
    federalPaid,
    statePaid,
    payrollPaid,
    federalBalance: federalPaid - federalIncomeTax,
    stateBalance: statePaid - stateIncomeTax,
    payrollBalance: payrollPaid - payrollTax,
    itemizing: r.itemizing,
    agi: r.agi,
  }
}
