import { describe, expect, test } from 'bun:test'
import { taxBirthYear } from '@/engine/core/dates.ts'
import { workingYearsRules } from '@/engine/rules/tables.ts'
import { qbiDeduction, seHealthInsuranceDeduction, studentLoanInterestDeduction } from '@/engine/tax/deductions.ts'
import { emptyFederalInput, federalTax } from '@/engine/tax/federal.ts'
import { payrollTax } from '@/engine/tax/payroll.ts'
import { scEvaluator, scParams } from '@/engine/tax/state/sc.ts'

// FR-TAX-10, FR-BLD-9, FR-BLD-11, NFR-TEST-11: working-years federal items and SC's 529 deduction.
// Sources: IRS Topic 751 and Pub 15 (FICA 6.2% to the wage base, 1.45% Medicare), https://www.irs.gov/taxtopics/tc751 ;
// IRS SE tax (92.35% of profit, 12.4% to the base less wages, 2.9%, half deductible),
// https://www.irs.gov/businesses/small-businesses-self-employed/self-employment-tax-social-security-and-medicare-taxes ;
// Form 8959 (Additional Medicare 0.9% over $200,000, $250,000 joint); IRC 3121(a)(5)(G) (Section 125);
// Pub 970 ch. 4 (student loan interest, 2025 phase-out $85,000–$100,000); Form 7206 (SE health insurance);
// IRC 199A and https://www.irs.gov/newsroom/qualified-business-income-deduction (20% of QBI, taxable income limit);
// S.C. Code 12-6-1140(11) and https://dor.sc.gov/individual-income-tax/deductions-and-credits (SC 529 contributions).

const base2026 = 184500 // 2026 OASDI wage base

describe('payroll and self-employment tax', () => {
  test('FICA on each earner, Additional Medicare on joint wages over $250,000', () => {
    const r = payrollTax({ status: 'mfj', taxableMax: base2026, wagesByPerson: [150000, 150000], seByPerson: [] })
    // 2 × (150,000 × 7.65%) + 0.9% × 50,000.
    expect(r.tax).toBeCloseTo(22950 + 450, 6)
  })

  test('SE earnings use what wages leave of the wage base; half the SE tax is deductible', () => {
    const r = payrollTax({ status: 'single', taxableMax: base2026, wagesByPerson: [170000], seByPerson: [50000] })
    // SE earnings 46,175: Social Security on 14,500 left of the base (1,798) + 2.9% Medicare (1,339.075).
    expect(r.seTax).toBeCloseTo(3137.075, 6)
    expect(r.halfSe).toBeCloseTo(1568.5375, 6)
    // FICA 13,005 + SE 3,137.075 + Additional Medicare 0.9% × 16,175.
    expect(r.tax).toBeCloseTo(13005 + 3137.075 + 145.575, 6)
  })

  test('Section 125 deductions are not FICA wages', () => {
    const r = payrollTax({
      status: 'single',
      taxableMax: base2026,
      wagesByPerson: [60000],
      seByPerson: [],
      section125ByPerson: [5000],
    })
    expect(r.tax).toBeCloseTo(55000 * 0.0765, 6)
  })

  test('401(k) deferrals lower income-tax wages but not FICA wages', () => {
    const r = federalTax({
      ...emptyFederalInput(2026, 'single'),
      taxableMax: base2026,
      wagesByPerson: [100000],
      preTax401kByPerson: [10000],
    })
    expect(r.agi).toBe(90000)
    expect(r.payrollTax).toBeCloseTo(7650, 6)
  })
})

describe('deductions', () => {
  test('student loan interest: $2,500 at most, phased out over the MAGI range (2025)', () => {
    const p = workingYearsRules.studentLoanInterest(2025).value
    expect(studentLoanInterestDeduction(4000, 80000, 'single', p)).toBe(2500)
    expect(studentLoanInterestDeduction(4000, 92500, 'single', p)).toBe(1250) // halfway through 85,000–100,000
    expect(studentLoanInterestDeduction(4000, 200000, 'mfj', p)).toBe(0)
    expect(studentLoanInterestDeduction(1200, 100000, 'mfj', p)).toBe(1200)
  })

  test('self-employed health insurance, up to SE earnings less half the SE tax', () => {
    expect(seHealthInsuranceDeduction(12000, 20000, 1413)).toBe(12000)
    expect(seHealthInsuranceDeduction(30000, 20000, 1413)).toBe(18587)
  })

  test('QBI: 20%, limited to 20% of taxable income less net capital gain; flagged above the threshold', () => {
    const threshold = workingYearsRules.qbi(2026).value.threshold.single
    expect(threshold).toBe(201775)
    const q = (qualifiedIncome: number, taxableBeforeQbi: number, netCapitalGain: number) =>
      qbiDeduction({ qualifiedIncome, taxableBeforeQbi, netCapitalGain, rate: 0.2, threshold })
    expect(q(50000, 80000, 5000)).toEqual({ deduction: 10000, aboveThreshold: false })
    expect(q(50000, 90000, 85000)).toEqual({ deduction: 1000, aboveThreshold: false })
    expect(q(300000, 250000, 0).aboveThreshold).toBe(true)
  })

  test('a sole proprietor’s return: half the SE tax above the line, then the QBI deduction', () => {
    const r = federalTax({
      ...emptyFederalInput(2026, 'single'),
      taxableMax: base2026,
      seByPerson: [60000],
      qualifiedBusinessIncome: 60000 - 4238.865,
    })
    // SE earnings 55,410 × 15.3% = 8,477.73; half is 4,238.865. AGI 55,761.135; less 16,100 = 39,661.135.
    // QBI deduction min(20% × 55,761.135, 20% × 39,661.135) = 7,932.227.
    expect(r.agi).toBeCloseTo(55761.135, 6)
    expect(r.qbiDeduction).toBeCloseTo(7932.227, 6)
    expect(r.taxableIncome).toBeCloseTo(31728.908, 6)
  })

  test('student loan interest and SE health insurance lower AGI', () => {
    const r = federalTax({
      ...emptyFederalInput(2026, 'single'),
      taxableMax: base2026,
      wagesByPerson: [50000],
      seByPerson: [20000],
      studentLoanInterest: 1000,
      seHealthInsurance: 6000,
    })
    const halfSe = (20000 * 0.9235 * 0.153) / 2
    expect(r.seHealthInsurance).toBe(6000)
    expect(r.studentLoanInterest).toBe(1000) // MAGI under 85,000 (projected)
    expect(r.agi).toBeCloseTo(50000 + 20000 - halfSe - 6000 - 1000, 6)
  })
})

describe('SC 529 deduction', () => {
  test('contributions to the Future Scholar plan are subtracted in full', () => {
    const p = scParams(2026)
    const without = scEvaluator('mfj', [false, false], p)(150000, 0, 0, [0, 0])
    const with529 = scEvaluator('mfj', [false, false], p, { contributions529: 15000 })(150000, 0, 0, [0, 0])
    expect(with529.subtractions - without.subtractions).toBe(15000)
    expect(without.tax - with529.tax).toBeCloseTo(15000 * 0.0521, 6)
  })
})

// C5 (code review 2026-12-15): IRC 1402(b)(2), no SE tax on net earnings under $400; Section 125 deductions beyond
// the wages don't make FICA wages negative; a January 1 birthday counts as 65 the year before (IRS Pub. 501, "Age").
describe('payroll and age edge cases', () => {
  const base = {
    status: 'single' as const,
    taxableMax: 184_500,
    wagesByPerson: [] as number[],
    seByPerson: [] as number[],
  }

  test('no SE tax on net earnings under $400', () => {
    expect(payrollTax({ ...base, seByPerson: [430] }).seTax).toBe(0) // 430 × 0.9235 = 397.11
    expect(payrollTax({ ...base, seByPerson: [440] }).seTax).toBeCloseTo(440 * 0.9235 * 0.153, 6)
  })

  test('Section 125 deductions larger than the wages leave no negative tax', () => {
    expect(payrollTax({ ...base, wagesByPerson: [3_000], section125ByPerson: [5_000] }).tax).toBe(0)
  })

  test('a January 1 birthday is a year earlier for tax ages', () => {
    expect(taxBirthYear('1962-01-01')).toBe(1961)
    expect(taxBirthYear('1962-01-02')).toBe(1962)
    expect(taxBirthYear('1962-12-31')).toBe(1962)
  })
})
