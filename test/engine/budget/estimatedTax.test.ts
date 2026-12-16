import { describe, expect, test } from 'bun:test'
import { estimateBudgetTax, type TaxHousehold } from '@/engine/budget/estimatedTax.ts'
import type { Occurrence } from '@/engine/budget/expand.ts'
import { centsToDollars } from '@/engine/money/index.ts'
import { federalRules, ssaRules } from '@/engine/rules/tables.ts'
import { emptyFederalInput, type FederalTaxInput, federalTax } from '@/engine/tax/federal.ts'

// The budget's estimated tax [FR-BUD-25, FR-TAX-12], one budget line per tax meaning, against the tax engine called
// directly with the input each line should become [test coverage review 2026-12-16, T2].

const year = federalRules.latestYear
const single: TaxHousehold = { status: 'single', birthYears: [1980] }
const couple: TaxHousehold = { status: 'mfj', birthYears: [1970, 1972] }

/** One budget line per role, in dollars; the account id is the role, with `@1` for Person 2's. */
function estimate(lines: Record<string, number>, hh: TaxHousehold = single) {
  const occ: Occurrence[] = Object.entries(lines).map(([acctId, dollars], i) => ({
    lineId: `l${i}`,
    date: `${year}-06-01`,
    month: 6,
    amount: Math.round(dollars * 100),
    acctId,
  }))
  return estimateBudgetTax(
    year,
    occ,
    (a) => a.split('@')[0],
    (a) => (a.endsWith('@1') ? 1 : 0),
    hh,
    0.025,
  )
}

/** The tax engine on the input a budget should give. */
function direct(input: Partial<FederalTaxInput>, hh: TaxHousehold = single) {
  return federalTax({
    ...emptyFederalInput(year, hh.status),
    taxableMax: ssaRules.taxableMax(year)!,
    wagesByPerson: [0, 0],
    seByPerson: [0, 0],
    studentLoanInterest: 0,
    seHealthInsurance: 0,
    itemized: { propertyTax: 0, mortgageInterest: 0, medical: 0, charity: 0 },
    ...input,
  })
}

const dollars = (cents: number) => centsToDollars(cents)

describe('each kind of income', () => {
  const cases: [string, Record<string, number>, Partial<FederalTaxInput>][] = [
    ['wages and a bonus', { wages: 60_000, bonus: 5_000 }, { wagesByPerson: [65_000, 0] }],
    ['self-employment income', { 'self-employment-income': 50_000 }, { seByPerson: [50_000, 0] }],
    [
      'self-employment income less business costs (Schedule C net profit)',
      { 'self-employment-income': 50_000, 'business-expense': 12_000 },
      { seByPerson: [38_000, 0] },
    ],
    ['interest', { wages: 40_000, interest: 3_000 }, { wagesByPerson: [40_000, 0], investmentOrdinary: 3_000 }],
    ['dividends', { wages: 40_000, dividends: 4_000 }, { wagesByPerson: [40_000, 0], qualifiedDividends: 4_000 }],
    ['capital gains', { wages: 40_000, 'capital-gains': 10_000 }, { wagesByPerson: [40_000, 0], ltcg: 10_000 }],
    [
      'Social Security benefits',
      { pension: 30_000, 'social-security-benefits': 24_000 },
      { ordinary: 30_000, socialSecurity: 24_000 },
    ],
    ['an annuity', { annuity: 20_000 }, { ordinary: 20_000 }],
    [
      'rental and other taxable income',
      { 'rental-income': 9_000, 'other-taxable-income': 1_000 },
      { ordinary: 10_000 },
    ],
    ['non-taxable income', { wages: 40_000, 'gifts-received': 15_000 }, { wagesByPerson: [40_000, 0] }],
  ]
  for (const [name, lines, input] of cases)
    test(name, () => {
      const est = estimate(lines)
      const d = direct(input)
      expect(dollars(est.federalIncomeTax)).toBeCloseTo(d.incomeTax, 2)
      // Rounded to cents.
      expect(dollars(est.payrollTax)).toBeCloseTo(d.payrollTax, 1)
      expect(est.agi).toBeCloseTo(d.agi, 6)
    })

  test('a business loss offsets other income and owes no self-employment tax', () => {
    const est = estimate({ wages: 60_000, 'self-employment-income': 5_000, 'business-expense': 8_000 })
    expect(est.agi).toBeCloseTo(direct({ wagesByPerson: [60_000, 0] }).agi - 3_000, 6)
    expect(dollars(est.payrollTax)).toBeCloseTo(60_000 * 0.0765, 2)
  })

  test('wages and self-employment income go to their owner (each person’s wage base)', () => {
    // $120,000 of wages each: under the wage base per person, so all of it owes Social Security tax (one person's
    // $240,000 would pass the wage base), and under the $250,000 joint Additional Medicare threshold.
    const est = estimate({ wages: 120_000, 'wages@1': 120_000 }, couple)
    expect(dollars(est.payrollTax)).toBeCloseTo(240_000 * 0.0765, 1)
    const d = direct({ wagesByPerson: [120_000, 120_000] }, couple)
    expect(dollars(est.payrollTax)).toBeCloseTo(d.payrollTax, 1)
  })
})

describe('deductions', () => {
  test('itemized deductions, each to its line', () => {
    const est = estimate({
      wages: 150_000,
      'charitable-giving': 8_000,
      'mortgage-interest': 12_000,
      'property-tax': 4_000,
      'personal-property-tax': 1_000,
      'medical-out-of-pocket': 15_000,
      'medicare-premiums': 2_000,
    })
    const d = direct({
      wagesByPerson: [150_000, 0],
      itemized: { charity: 8_000, mortgageInterest: 12_000, propertyTax: 5_000, medical: 17_000 },
    })
    expect(est.itemizing).toBe(true)
    expect(dollars(est.federalIncomeTax)).toBeCloseTo(d.incomeTax, 2)
  })

  test('above-the-line: student loan interest and self-employed health insurance', () => {
    const est = estimate({
      'self-employment-income': 60_000,
      'student-loan-interest': 2_000,
      'self-employed-health-insurance': 6_000,
    })
    const d = direct({ seByPerson: [60_000, 0], studentLoanInterest: 2_000, seHealthInsurance: 6_000 })
    expect(est.agi).toBeCloseTo(d.agi, 6)
    expect(est.agi).toBeLessThan(direct({ seByPerson: [60_000, 0] }).agi - 7_000)
  })
})

describe('what the budget pays toward each tax', () => {
  test('withholding and estimated payments, each against its own tax', () => {
    const est = estimate(
      {
        wages: 80_000,
        'federal-income-tax': 6_000,
        'estimated-tax-federal': 1_000,
        'state-income-tax': 2_500,
        'estimated-tax-state': 500,
        'social-security-tax': 4_960,
        'medicare-tax': 1_160,
        'self-employment-tax': 0,
      },
      { ...single, state: 'SC' },
    )
    expect(est.federalPaid).toBe(700_000)
    expect(est.statePaid).toBe(300_000)
    expect(est.payrollPaid).toBe(612_000)
    expect(est.federalBalance).toBe(est.federalPaid - est.federalIncomeTax)
    expect(est.stateBalance).toBe(est.statePaid - est.stateIncomeTax)
    expect(est.payrollBalance).toBe(est.payrollPaid - est.payrollTax)
    // Payroll: 7.65% of the wages; the payments match it to the cent.
    expect(est.payrollBalance).toBe(0)
  })

  test('lines without an account or a known role are left out', () => {
    const est = estimate({ wages: 50_000, 'essential-living': 30_000, 'not-a-role': 10_000 })
    expect(est.agi).toBeCloseTo(direct({ wagesByPerson: [50_000, 0] }).agi, 6)
  })
})

test('a year after the latest table projects the wage base with inflation', () => {
  const later = estimateBudgetTax(
    year + 2,
    [{ lineId: 'w', date: `${year + 2}-06-01`, month: 6, amount: 100_000_000, acctId: 'wages' }],
    (a) => a,
    () => 0,
    single,
    0.03,
  )
  const base = ssaRules.taxableMax(ssaRules.latestTaxableMaxYear)!
  const projected = base * 1.03 ** (year + 2 - ssaRules.latestTaxableMaxYear)
  // $1,000,000 of wages: Social Security tax stops at the projected wage base.
  const expected = projected * 0.062 + 1_000_000 * 0.0145 + 0.009 * (1_000_000 - 200_000)
  expect(dollars(later.payrollTax)).toBeCloseTo(expected, 0)
})
