import { describe, expect, test } from 'bun:test'
import {
  deferralLimit,
  employerMatch,
  fullMatchShare,
  hsaLimit,
  iraContribution,
  phasedLimit,
  planContribution,
} from '@/engine/building/contributions.ts'
import { limitRules } from '@/engine/rules/tables.ts'

// FR-BLD-2, D: OQ-BLD-10, D: OQ-BLD-11, D: OQ-BLD-12, NFR-TEST-11: contribution limits and rules, each from its IRS
// source (data/rules/irs/limits.json).

const L2025 = limitRules.params(2025).value
const L2026 = limitRules.params(2026).value

describe('limits from rule data', () => {
  test('2025: IRS Notice 2024-80 and Rev. Proc. 2024-25', () => {
    // https://www.irs.gov/newsroom/401k-limit-increases-to-23500-for-2025-ira-limit-remains-7000
    expect(L2025.deferral).toBe(23_500) // IRC 402(g)(1)
    expect(L2025.catchUp).toBe(7_500) // IRC 414(v)(2)(B)(i)
    expect(L2025.catchUp6063).toBe(11_250) // IRC 414(v)(2)(E), SECURE 2.0 sec. 109: 150% of $7,500
    expect(L2025.annualAdditions).toBe(70_000) // IRC 415(c)(1)(A)
    expect(L2025.ira).toBe(7_000) // IRC 219(b)(5)(A)
    expect(L2025.iraCatchUp).toBe(1_000) // IRC 219(b)(5)(B)
    expect(L2025.rothIraPhaseout.single).toEqual([150_000, 165_000]) // IRC 408A(c)(3)
    expect(L2025.rothIraPhaseout.mfj).toEqual([236_000, 246_000])
    expect(L2025.traditionalIraCovered.single).toEqual([79_000, 89_000]) // IRC 219(g)
    expect(L2025.traditionalIraCovered.mfj).toEqual([126_000, 146_000])
    expect(L2025.traditionalIraSpouseCovered).toEqual([236_000, 246_000])
    // https://www.irs.gov/pub/irs-drop/rp-24-25.pdf (IRC 223(b)(2))
    expect([L2025.hsaSelf, L2025.hsaFamily, L2025.hsaCatchUp55]).toEqual([4_300, 8_550, 1_000])
  })

  test('2026: IRS Notice 2025-67 and Rev. Proc. 2025-19', () => {
    expect([L2026.deferral, L2026.catchUp, L2026.catchUp6063, L2026.annualAdditions]).toEqual([
      24_500, 8_000, 11_250, 72_000,
    ])
    expect([L2026.ira, L2026.iraCatchUp, L2026.rothCatchUpWages]).toEqual([7_500, 1_100, 150_000])
    expect(L2026.rothIraPhaseout.mfj).toEqual([242_000, 252_000])
    expect([L2026.hsaSelf, L2026.hsaFamily]).toEqual([4_400, 8_750])
  })

  test('later years are indexed and rounded down to each limit’s step (402(g)(4), 415(d)(4), 219(b)(5)(C), 223(g))', () => {
    const p = limitRules.params(2030, 1.1)
    expect(p.projected).toBe(true)
    expect(p.value.deferral).toBe(26_500) // 24,500 × 1.1 = 26,950 → $500 steps
    expect(p.value.annualAdditions).toBe(79_000) // 79,200 → $1,000 steps
    expect(p.value.ira).toBe(8_000) // 8,250 → $500 steps
    expect(p.value.hsaSelf).toBe(4_800) // 4,840 → $50 steps
    expect(p.value.hsaCatchUp55).toBe(1_000) // not indexed (IRC 223(b)(3))
  })
})

describe('employer plans', () => {
  test('catch-up at 50; the higher catch-up at 60 through 63 replaces it (IRC 414(v)(2)(E))', () => {
    expect(deferralLimit(49, L2026)).toEqual({ base: 24_500, catchUp: 0 })
    expect(deferralLimit(50, L2026).catchUp).toBe(8_000)
    expect(deferralLimit(60, L2026).catchUp).toBe(11_250)
    expect(deferralLimit(63, L2026).catchUp).toBe(11_250)
    expect(deferralLimit(64, L2026).catchUp).toBe(8_000)
  })

  test('a two-tier match: 100% of the first 3% and 50% of the next 2% [D: OQ-BLD-10]', () => {
    const tiers = [
      { rate: 1, upTo: 0.03 },
      { rate: 0.5, upTo: 0.02 },
    ]
    expect(employerMatch(0.06 * 100_000, 100_000, tiers)).toBeCloseTo(4_000)
    expect(employerMatch(0.04 * 100_000, 100_000, tiers)).toBeCloseTo(3_500)
    expect(employerMatch(0.02 * 100_000, 100_000, tiers)).toBeCloseTo(2_000)
    expect(fullMatchShare(tiers)).toBeCloseTo(0.05)
  })

  const base = {
    pay: 200_000,
    rothShare: 0,
    match: [{ rate: 1, upTo: 0.04 }],
    nonElective: 0,
    otherDeferrals: 0,
    priorYearWages: 0,
    rothCatchUpRuleInForce: true,
    limits: L2026,
  }
  test('deferrals cap at 402(g) plus catch-up, shared across a person’s plans, with a warning', () => {
    const r = planContribution({ ...base, elected: 40_000, age: 45 })
    expect(r.traditional).toBe(24_500)
    expect(r.capped).toBe(15_500)
    expect(r.warnings[0]).toMatch(/above this year's limit/)
    expect(r.employer).toBe(8_000)
    const second = planContribution({ ...base, elected: 10_000, age: 45, otherDeferrals: 20_000 })
    expect(second.traditional).toBe(4_500)
  })

  test('catch-up is Roth when last year’s wages passed the threshold (IRC 414(v)(7), SECURE 2.0 sec. 603)', () => {
    const r = planContribution({ ...base, elected: 32_500, age: 55, priorYearWages: 180_000 })
    expect([r.traditional, r.roth]).toEqual([24_500, 8_000])
    const under = planContribution({ ...base, elected: 32_500, age: 55, priorYearWages: 140_000 })
    expect([under.traditional, under.roth]).toEqual([32_500, 0])
  })

  test('employee and employer additions cap at 415(c), catch-ups excluded', () => {
    const r = planContribution({ ...base, pay: 400_000, elected: 24_500, age: 45, match: [], nonElective: 0.15 })
    expect(r.traditional + r.employer).toBe(72_000)
  })
})

describe('IRAs and HSAs', () => {
  test('the phase-out reduction: rounded up to $10, at least $200 (Pub 590-A worksheet 2-2)', () => {
    expect(phasedLimit(7_000, 150_000, [150_000, 165_000])).toBe(7_000)
    expect(phasedLimit(7_000, 157_500, [150_000, 165_000])).toBe(3_500)
    expect(phasedLimit(7_000, 164_900, [150_000, 165_000])).toBe(200)
    expect(phasedLimit(7_000, 165_000, [150_000, 165_000])).toBe(0)
    expect(phasedLimit(7_000, 151_234, [150_000, 165_000])).toBe(6_430) // 7,000 × 13,766/15,000 = 6,424.1 → 6,430
  })

  const ira = {
    age: 40,
    compensation: 80_000,
    status: 'single' as const,
    covered: true,
    spouseCovered: false,
    otherIra: 0,
    limits: L2026,
  }
  test('Roth IRA contributions phase out by MAGI and are flagged above eligibility [D: OQ-BLD-12]', () => {
    expect(iraContribution({ ...ira, elected: 7_500, kind: 'roth', magi: 100_000 }).contributed).toBe(7_500)
    const over = iraContribution({ ...ira, elected: 7_500, kind: 'roth', magi: 170_000 })
    expect(over.contributed).toBe(0)
    expect(over.warnings[0]).toMatch(/backdoor Roth isn’t modeled/)
    expect(iraContribution({ ...ira, elected: 9_000, kind: 'roth', magi: 50_000, age: 50 }).contributed).toBe(8_600)
    expect(
      iraContribution({ ...ira, elected: 7_500, kind: 'roth', magi: 50_000, compensation: 3_000 }).contributed,
    ).toBe(3_000)
  })

  test('traditional IRA deductions phase out for workplace-plan participants (IRC 219(g))', () => {
    expect(iraContribution({ ...ira, elected: 7_500, kind: 'traditional', magi: 70_000 }).deductible).toBe(7_500)
    expect(iraContribution({ ...ira, elected: 7_500, kind: 'traditional', magi: 86_000 }).deductible).toBe(3_750)
    expect(iraContribution({ ...ira, elected: 7_500, kind: 'traditional', magi: 95_000 }).deductible).toBe(0)
    expect(
      iraContribution({ ...ira, elected: 7_500, kind: 'traditional', magi: 95_000, covered: false }).deductible,
    ).toBe(7_500)
    const spouse = { ...ira, status: 'mfj' as const, covered: false, spouseCovered: true }
    expect(iraContribution({ ...spouse, elected: 7_500, kind: 'traditional', magi: 247_000 }).deductible).toBe(3_750)
  })

  test('HSA limits: self or family, the age-55 catch-up, prorated by months covered (IRC 223(b))', () => {
    expect(hsaLimit(false, 40, 12, L2026)).toBe(4_400)
    expect(hsaLimit(true, 56, 12, L2026)).toBe(9_750)
    expect(hsaLimit(true, 40, 6, L2026)).toBe(4_375)
  })
})
