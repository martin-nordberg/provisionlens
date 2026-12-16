// Asserts every figure in docs/worked-examples.md [NFR-TEST-6].

import { describe, expect, test } from 'bun:test'
import { additionalTaxRate, withdrawDeferredAnnuity } from '@/engine/accounts/deferredAnnuity.ts'
import { drawRoth, earlyDistributionRate } from '@/engine/accounts/earlyDistributions.ts'
import { inheritedRequired, inheritedRules, inheritedScheduled } from '@/engine/accounts/inheritedIra.ts'
import { lifetimeRmd } from '@/engine/accounts/rmd.ts'
import { parseYM, SsaAge } from '@/engine/core/dates.ts'
import { medicareRules, ssaRules } from '@/engine/rules/tables.ts'
import { monthlyBenefit, ownBenefitFactor } from '@/engine/ss/ownBenefit.ts'
import { bendPoints, colaWithFallback, PiaCalculator, projectedAwi } from '@/engine/ss/pia.ts'
import { spousalExcess } from '@/engine/ss/spouse.ts'
import { emptyFederalInput, federalEvaluator, federalTax } from '@/engine/tax/federal.ts'
import { irmaaTier, monthlyPremiums } from '@/engine/tax/irmaa.ts'
import { scTax } from '@/engine/tax/state/sc.ts'
import { fundConversionTax } from '@/engine/withdraw/conversionFunding.ts'
import { solveWithdrawals } from '@/engine/withdraw/solver.ts'

const awi = projectedAwi(0.04)
const cola = colaWithFallback(() => 0)
const person = {
  birthDate: '1961-05-14',
  record: Array.from({ length: 40 }, (_, i) => ({ year: 1983 + i, amount: ssaRules.awi(1983 + i)! })),
  projected: [],
}

describe('1. PIA from an earnings record', () => {
  const calc = new PiaCalculator(person, awi)
  test('eligibility and indexing years', () => {
    expect(calc.eligibilityYear).toBe(2023)
    expect(calc.indexingYear).toBe(2021)
  })
  test('AIME, bend points, PIA', () => {
    expect(63795.13 + 34 * 60575.07).toBeCloseTo(2123347.51, 2)
    expect(calc.aime(2022)).toBe(5055)
    expect(bendPoints(2023, awi)).toEqual([1115, 6721])
    expect(calc.basePia(2022)).toBe(2264.3)
  })
  test('COLA table', () => {
    expect(calc.piaInYear(2024, cola)).toBe(2336.7)
    expect(calc.piaInYear(2025, cola)).toBe(2395.1)
    expect(calc.piaInYear(2026, cola)).toBe(2462.1)
    expect(calc.piaInYear(2027, cola)).toBe(2550.7)
  })
})

describe('2. Benefit at a claiming age', () => {
  const age = new SsaAge('1961-05-14')
  test('15 months early', () => {
    const f = ownBenefitFactor(parseYM('2027-02'), age)
    expect(age.fraMonth - parseYM('2027-02')).toBe(15)
    expect(f).toBeCloseTo(0.916667, 6)
    expect(monthlyBenefit(2550.7, f)).toBe(2338)
  })
  test('at 70', () => expect(ownBenefitFactor(parseYM('2031-05'), age)).toBeCloseTo(1.24, 10))
})

test('3. Spousal excess', () => {
  const s = new SsaAge('1963-02-02')
  expect(spousalExcess(3000, 1000, s.fraMonth - 24, s)).toBeCloseTo(416.67, 2)
})

describe('4. One year of federal and SC tax', () => {
  const fed = federalTax({
    ...emptyFederalInput(2026, 'mfj'),
    count65: 2,
    taxableMax: 184500,
    socialSecurity: 50000,
    ordinary: 80000,
    qualifiedDividends: 5000,
    ltcg: 10000,
  })
  test('federal', () => {
    expect(fed.provisionalIncome).toBe(120000)
    expect(fed.taxableSocialSecurity).toBe(42500)
    expect(fed.agi).toBe(137500)
    expect(fed.deduction).toBe(47500)
    expect(fed.taxableIncome).toBe(90000)
    expect(fed.ordinaryTax).toBeCloseTo(8504, 6)
    expect(fed.capitalGainsTax).toBe(0)
  })
  test('South Carolina', () => {
    const sc = scTax({
      year: 2026,
      status: 'mfj',
      priceFactor: 1,
      federalAgi: fed.agi,
      taxableSocialSecurity: fed.taxableSocialSecurity,
      ltcg: 10000,
      people: [
        { retirementIncome: 40000, is65: true },
        { retirementIncome: 40000, is65: true },
      ],
    })
    expect(sc.subtractions).toBe(76900)
    expect(sc.deduction).toBe(14320)
    expect(sc.taxableIncome).toBe(46280)
    expect(sc.tax).toBeCloseTo(1445.19, 2)
  })
})

test('5. IRMAA', () => {
  const m = medicareRules.params(2026).value
  const tier = irmaaTier(230000, 'mfj', m)
  expect(tier).toBe(1)
  const p = monthlyPremiums(tier, m)
  expect(p.partB - m.partBStandardMonthly).toBeCloseTo(81.2, 6)
  expect(p.partDSurcharge).toBe(14.5)
  expect(12 * (p.partB - m.partBStandardMonthly + p.partDSurcharge)).toBeCloseTo(1148.4, 6)
})

test('6. Lifetime RMD', () => {
  expect(lifetimeRmd('1955-03-01', 2027, 500000)).toBe(0)
  expect(lifetimeRmd('1955-03-01', 2028, 500000)).toBeCloseTo(18867.92, 2)
})

test('7. Inherited IRA schedule', () => {
  const r = inheritedRules({
    flavor: 'traditional',
    decedentBirthDate: '1938-07-01',
    decedentDeathDate: '2023-04-15',
    beneficiaryBirthDate: '1963-02-02',
    beneficiaryClass: 'designated',
  })
  expect(r.deadlineYear).toBe(2033)
  expect(r.initialDivisor).toBe(26.2)
  expect(inheritedRequired(r, 2027, 210000)).toBeCloseTo(9051.72, 2)
  expect(inheritedScheduled(r, 'even', 2027, 210000)).toBeCloseTo(30000, 6)
})

test('8. One withdrawal solve', () => {
  const r = solveWithdrawals({
    accounts: [{ kind: 'traditional', owner: 0, available: 1e6, gainFrac: 0, reserve: 0, penaltyRate: 0 }],
    strategy: { kind: 'conventional' },
    inflows: 40000,
    spending: 80000,
    tax: (d) => {
      const f = federalTax({
        ...emptyFederalInput(2026, 'mfj'),
        count65: 2,
        taxableMax: 184500,
        socialSecurity: 40000,
        ordinary: d.ordinaryByPerson[0],
      })
      return { total: f.total, ordinaryTaxable: f.ordinaryTaxable, magi: f.magi }
    },
  })
  expect(r.withdrawals[0]).toBeCloseTo(41484.66, 0)
  expect(r.tax.total).toBeCloseTo(1484.66, 0)
})

describe('9. Paying a Roth conversion tax by selling shares', () => {
  const fed = (ordinary: number, ltcg: number) =>
    federalTax({ ...emptyFederalInput(2026, 'mfj'), taxableMax: 184500, ordinary, ltcg }).total
  test('conversion tax, then the fixed point with the funding gain', () => {
    expect(fed(140_000, 0) - fed(120_000, 0)).toBeCloseTo(3100, 6)
    const f = fundConversionTax((g) => fed(140_000, g) - fed(120_000, 0), {
      freeCash: 0,
      taxableBalance: 100_000,
      gainFrac: 0.5,
      reserveCash: 0,
    })
    expect(f.tax).toBeCloseTo(3351.35, 1)
    expect(f.sold).toBeCloseTo(3351.35, 1)
    expect(f.gain).toBeCloseTo(1675.68, 1)
  })
})

describe('10. Itemized deductions', () => {
  const input = (mortgageInterest: number) => ({
    ...emptyFederalInput(2026, 'mfj' as const),
    count65: 2,
    taxableMax: 184500,
    socialSecurity: 50000,
    ordinary: 80000,
    qualifiedDividends: 5000,
    ltcg: 10000,
    itemized: { propertyTax: 6000, mortgageInterest, medical: 15000, charity: 5000 },
    stateIncomeTax: () => 1445.19,
  })
  test('itemizes when it beats the standard deduction', () => {
    const fed = federalTax(input(20000))
    expect(fed.itemized).toBeCloseTo(36445.19, 2)
    expect(fed.itemizing).toBe(true)
    expect(fed.deduction).toBeCloseTo(48445.19, 2)
    expect(fed.taxableIncome).toBeCloseTo(89054.81, 2)
    expect(fed.ordinaryTax).toBeCloseTo(8390.58, 2)
    expect(fed.capitalGainsTax).toBe(0)
  })
  test('standard wins with less interest', () => {
    const fed = federalTax(input(14000))
    expect(fed.itemized).toBeCloseTo(30445.19, 2)
    expect(fed.itemizing).toBe(false)
    expect(fed.deduction).toBe(47500)
  })
})

describe('11. Withdrawals from a deferred annuity', () => {
  // IRC 72(e)(2)(B): gains first; IRC 72(q): 10% before 59½; IRC 1411(c)(1)(A)(i): annuities are net investment
  // income. IRS Pub. 575, https://www.irs.gov/publications/p575
  test('gains first, then basis, year by year', () => {
    const a = { balance: 200_000, basis: 120_000 }
    const rows: [number, number, number][] = []
    for (let k = 0; k < 7; k++) {
      const r = withdrawDeferredAnnuity(a, 20_000)
      rows.push([r.gain, r.basis, a.basis])
      a.balance *= 1.05
    }
    expect(rows.slice(0, 5).every(([gain, basis]) => gain === 20_000 && basis === 0)).toBe(true)
    expect(rows[5]![0]).toBeCloseTo(19_218.06, 2)
    expect(rows[5]![1]).toBeCloseTo(781.94, 2)
    expect(rows[5]![2]).toBeCloseTo(119_218.06, 2)
    expect(rows[6]![0]).toBeCloseTo(5_960.9, 2)
    expect(rows[6]![1]).toBeCloseTo(14_039.1, 2)
    expect(a.balance).toBeCloseTo(110_437.91, 2)
  })
  test('the additional tax at 58, none past 59½', () => {
    expect(additionalTaxRate(58) * 20_000).toBeCloseTo(2_000, 6)
    expect(additionalTaxRate(62)).toBe(0)
  })
  test('NIIT on the smaller of the gain and MAGI above the threshold', () => {
    const i = { ...emptyFederalInput(2026, 'mfj'), ordinary: 240_000 }
    expect(federalEvaluator(i)(20_000, 0, undefined, 20_000).niit).toBeCloseTo(380, 6)
    expect(federalEvaluator(i)(20_000, 0).niit).toBe(0)
  })
})

describe('12. Early withdrawals from retirement accounts', () => {
  // Born 1975, left work in 2027 at 52, drawing in 2028 at 53.
  const owner = { age: 53, birthYear: 1975, leftWorkYear: 2027 }

  test('the 10% on a traditional IRA, and on a 401(k) left before the year of 55', () => {
    expect(earlyDistributionRate({ kind: 'traditional' }, owner, 2028) * 60_000).toBeCloseTo(6_000, 6)
    expect(earlyDistributionRate({ kind: 'traditional', employerPlan: true }, owner, 2028) * 60_000).toBeCloseTo(
      6_000,
      6,
    )
    const at55 = { age: 56, birthYear: 1975, leftWorkYear: 2030 }
    expect(earlyDistributionRate({ kind: 'traditional', employerPlan: true }, at55, 2031)).toBe(0)
  })

  test('a Roth’s contributions first, then earnings with the 10%', () => {
    const roth = { balance: 100_000, earnings: 30_000 }
    expect(drawRoth({ ...roth }, 70_000)).toBe(0)
    const earned = drawRoth({ ...roth }, 80_000)
    expect(earned).toBe(10_000)
    expect(earned * earlyDistributionRate({ kind: 'roth' }, owner, 2028)).toBeCloseTo(1_000, 6)
  })
})
