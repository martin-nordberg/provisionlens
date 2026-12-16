// Payroll and self-employment tax [FR-TAX-10, FR-BLD-9]. Sources: IRC 3101 and 3121 (FICA: 6.2% Social Security on
// wages up to the wage base, 1.45% Medicare); IRC 1401 and 1402 (SE tax on 92.35% of net profit, 12.4% Social
// Security up to the wage base less W-2 wages, 2.9% Medicare, half deductible under IRC 164(f)); IRC 3101(b)(2)
// (Additional Medicare 0.9% over $200,000, or $250,000 joint, on wages and SE earnings combined). Section 125
// (cafeteria plan) deductions, including HSA contributions through payroll and health premiums, are not FICA wages
// (IRC 3121(a)(5)(G)); traditional 401(k) deferrals are (IRC 3121(v)(1)(A)).
// https://www.irs.gov/taxtopics/tc751 ; https://www.irs.gov/businesses/small-businesses-self-employed/self-employment-tax-social-security-and-medicare-taxes
import { type FilingStatus, federalRules } from '../rules/tables.ts'

export type PayrollInput = {
  status: FilingStatus
  /** OASDI taxable maximum (wage base) for the year. */
  taxableMax: number
  /** Gross W-2 wages per person. */
  wagesByPerson: readonly number[]
  /** Net self-employment profit per person. */
  seByPerson: readonly number[]
  /** Section 125 deductions per person (premiums, HSA through payroll): not FICA wages. */
  section125ByPerson?: readonly number[]
}

export type PayrollResult = {
  /** Employee FICA plus SE tax plus Additional Medicare tax. */
  tax: number
  /** The deductible half of the SE tax. */
  halfSe: number
  /** SE tax alone. */
  seTax: number
}

export function payrollTax(i: PayrollInput): PayrollResult {
  const p = federalRules.payroll
  let tax = 0
  let halfSe = 0
  let seTotal = 0
  let medicareWages = 0
  const people = Math.max(i.wagesByPerson.length, i.seByPerson.length)
  for (let k = 0; k < people; k++) {
    // Section 125 deductions beyond the wages can't make FICA wages negative.
    const w = Math.max(0, (i.wagesByPerson[k] ?? 0) - (i.section125ByPerson?.[k] ?? 0))
    // Net earnings under $400 owe no SE tax (IRC 1402(b)(2)).
    const net = (i.seByPerson[k] ?? 0) * p.seNetFactor
    const se = net < p.seMinimum ? 0 : net
    tax += Math.min(w, i.taxableMax) * p.oasdiRate + w * p.medicareRate
    // The wage base is shared: SE earnings use what the person's wages leave of it.
    const seOasdiBase = Math.max(0, Math.min(se, i.taxableMax - w))
    const seTax = seOasdiBase * p.oasdiRate * 2 + se * p.medicareRate * 2
    tax += seTax
    halfSe += seTax / 2
    seTotal += seTax
    medicareWages += w + se
  }
  tax += p.additionalMedicare.rate * Math.max(0, medicareWages - p.additionalMedicare.threshold[i.status])
  return { tax, halfSe, seTax: seTotal }
}
