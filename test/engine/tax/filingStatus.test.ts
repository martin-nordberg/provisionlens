import { describe, expect, test } from 'bun:test'
import { prepare } from '@/engine/model/prepare.ts'
import { federalRules, medicareRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { bracketTax, emptyFederalInput, federalTax, taxableSocialSecurity } from '@/engine/tax/federal.ts'
import { filingStatus } from '@/engine/tax/filingStatus.ts'
import { irmaaTier } from '@/engine/tax/irmaa.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// FR-TAX-8, FR-HH-5: filing statuses. Sources: Rev. Proc. 2025-32 (2026 brackets, standard deductions, additional
// standard deduction and capital gain breakpoints by filing status),
// https://www.irs.gov/newsroom/irs-releases-tax-inflation-adjustments-for-tax-year-2026-including-amendments-from-the-one-big-beautiful-bill ;
// IRS Pub 915 (base amounts $25,000 and $34,000 for single and head of household); IRS Pub 501 (filing status);
// IRC 1411 (NIIT threshold $200,000 for head of household); CMS 2026 IRMAA (individual thresholds for single and
// head of household returns), https://www.cms.gov/newsroom/fact-sheets/2026-medicare-parts-b-premiums-deductibles.

describe('filing status', () => {
  test('joint while both are alive on January 1, then single or head of household', () => {
    expect(filingStatus({ bothAlive: true, qualifyingPerson: true })).toBe('mfj')
    expect(filingStatus({ bothAlive: false, qualifyingPerson: false })).toBe('single')
    expect(filingStatus({ bothAlive: false, qualifyingPerson: true })).toBe('hoh')
  })
})

describe('head of household rules, 2026', () => {
  const p = federalRules.params(2026).value

  test('brackets, standard deduction and capital gain breakpoints (Rev. Proc. 2025-32)', () => {
    expect(p.brackets.hoh.map(([lo]) => lo)).toEqual([0, 17700, 67450, 105700, 201775, 256225, 640600])
    expect(p.standardDeduction.hoh).toBe(24150)
    expect(p.additional65.hoh).toBe(2050)
    expect(p.ltcg.hoh).toEqual([66200, 579600])
    // 10% of 17,700 + 12% of 38,150 = 1,770 + 4,578.
    expect(bracketTax(55850, p.brackets.hoh)).toBeCloseTo(6348, 6)
  })

  test('Social Security base amounts are the single ones (Pub 915)', () => {
    expect(taxableSocialSecurity(20000, 20000, 'hoh')).toBe(taxableSocialSecurity(20000, 20000, 'single'))
    expect(federalRules.ssTaxation.hoh).toEqual([25000, 34000])
  })

  test('IRMAA uses the individual thresholds (CMS)', () => {
    const m = medicareRules.params(2026).value
    expect(m.thresholds.hoh).toEqual(m.thresholds.single)
    expect(irmaaTier(120000, 'hoh', m)).toBe(1)
  })

  test('a worked head of household return: wages 80,000, under 65', () => {
    const r = federalTax({ ...emptyFederalInput(2026, 'hoh'), wagesByPerson: [80000], taxableMax: 184500 })
    // AGI 80,000 − 24,150 standard deduction = 55,850 taxable; 1,770 + 4,578 = 6,348.
    expect(r.taxableIncome).toBe(55850)
    expect(r.incomeTax).toBeCloseTo(6348, 6)
    // FICA: 6.2% + 1.45% of 80,000; no additional Medicare tax below 200,000.
    expect(r.payrollTax).toBeCloseTo(6120, 6)
  })
})

describe('a single adult’s household, worked example', () => {
  test('2027 federal tax at 2026 amounts', async () => {
    const parsed = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/single.yaml', import.meta.url)).text())
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors))
    const prep = prepare(parsed.value)
    const row = runDeterministic(prep, prep.baseYM).rows![0]!
    // Social Security 30,000; pension 40,000; no withdrawals (income covers spending).
    // Provisional income 40,000 + 15,000 = 55,000 → taxable benefits min(25,500, 0.85 × 21,000 + 4,500) = 22,350.
    // AGI 62,350. Deduction 16,100 + 2,050 (65 or older) + 6,000 senior deduction (MAGI under 75,000) = 24,150.
    // Taxable 38,200: 10% × 12,400 + 12% × 25,800 = 1,240 + 3,096 = 4,336.
    expect(row.status).toBe('single')
    expect(row.ss[0]).toBe(30000)
    expect(row.agi).toBeCloseTo(62350, 6)
    expect(row.deduction).toBeCloseTo(24150, 6)
    expect(row.taxableIncome).toBeCloseTo(38200, 6)
    expect(row.federalTax).toBeCloseTo(4336, 6)
    expect(row.withdrawals.every((w) => w === 0)).toBe(true)
  })
})
