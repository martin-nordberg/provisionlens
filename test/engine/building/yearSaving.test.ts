import { describe, expect, test } from 'bun:test'
import { deferralLimit } from '@/engine/building/contributions.ts'
import type { EngineContribution } from '@/engine/building/prepareBuilding.ts'
import { soloContribution } from '@/engine/building/selfEmployment.ts'
import { type SavingInput, savingFromPay } from '@/engine/building/yearSaving.ts'
import { limitRules } from '@/engine/rules/tables.ts'

// One year's saving from pay [FR-BLD-2, FR-BLD-3, FR-BLD-10]: a solo 401(k) and HSA contributions, routed to their
// accounts, totals and remaining room [test coverage review 2026-12-16, T4]. The limits are IRS's: 402(g) and 415(c)
// (IRS Notice 2025-67 for 2026), and the HSA limits of IRC 223(b) (Rev. Proc. 2025-19 for 2026), via data/rules.

const L = limitRules.params(2026).value

const input = (contributions: EngineContribution[], over: Partial<SavingInput> = {}): SavingInput => ({
  contributions,
  year: 2026,
  price: 1,
  ages: [45, 45],
  wages: [0, 0],
  selfEmployment: [0, 0],
  seProfit: [0, 0],
  halfSe: [0, 0],
  priorWages: [0, 0],
  hsaMonths: [12, 12],
  family: false,
  magiEstimate: 100_000,
  status: 'mfj',
  limits: L,
  ...over,
})

const contribution = (o: Partial<EngineContribution>): EngineContribution => ({
  person: 0,
  kind: 'plan',
  account: 0,
  rothAccount: 1,
  iraKind: 'traditional',
  rothShare: 0,
  match: [],
  nonElective: 0,
  ...o,
})

describe('a solo 401(k)', () => {
  // $120,000 of net profit; half of SE tax on 92.35% of it at 15.3%.
  const profit = 120_000
  const halfSe = (profit * 0.9235 * 0.153) / 2
  const se = {
    seProfit: [profit, 0] as const,
    halfSe: [halfSe, 0] as const,
    selfEmployment: [profit - halfSe, 0] as const,
  }
  const solo = contribution({
    kind: 'solo',
    account: 2,
    rothAccount: 3,
    amount: 20_000,
    rothShare: 0.25,
    nonElective: 0.2,
  })

  test('the deferral and the employer contribution go to the plan, the Roth share to its Roth account', () => {
    const r = savingFromPay(input([solo], se))
    const s = soloContribution({
      netProfit: profit,
      halfSe,
      age: 45,
      otherDeferrals: 0,
      electedDeferral: 20_000,
      employerRate: 0.2,
      limits: L,
    })
    expect(s.deferral).toBe(20_000)
    expect(s.employer).toBeGreaterThan(0)
    const roth = 20_000 * 0.25
    expect(r.deposits.get(2)).toBeCloseTo(20_000 - roth + s.employer, 6)
    expect(r.deposits.get(3)).toBeCloseTo(roth, 6)
    // The owner's contributions are all their own (no employer but themselves), and the Roth part isn't deductible.
    expect(r.employee).toBeCloseTo(20_000 + s.employer, 6)
    expect(r.employer).toBe(0)
    expect(r.deductible).toBeCloseTo(20_000 - roth + s.employer, 6)
    expect(r.seRetirement[0]).toBeCloseTo(20_000 - roth + s.employer, 6)
    expect(r.room.own[0]).toBe(20_000)
    expect(r.preTax).toEqual([0, 0])
    expect(r.warnings).toEqual([])
  })

  test('the deferral shares the 402(g) limit with a job’s plan, and the excess is reported', () => {
    // $15,000 deferred at a job first; the solo plan gets what the limit leaves.
    const job = contribution({ kind: 'plan', account: 0, amount: 15_000 })
    const r = savingFromPay(input([solo, job], { ...se, wages: [60_000, 0] }))
    const left = deferralLimit(45, L).base - 15_000
    expect(left).toBeLessThan(20_000)
    expect(r.room.own[0]).toBeCloseTo(15_000 + left, 6)
    expect(r.warnings).toContain('The solo 401(k) deferral is above this year’s limit; the excess isn’t contributed.')
  })

  test('nothing without a profit', () => {
    const r = savingFromPay(input([solo], { seProfit: [-5_000, 0], halfSe: [0, 0] }))
    expect(r.deposits.size).toBe(0)
    expect(r.employee).toBe(0)
  })
})

describe('an HSA', () => {
  const hsa = (o: Partial<EngineContribution> = {}) => contribution({ kind: 'hsa', account: 4, amount: 10_000, ...o })
  const pay = { wages: [80_000, 0] as const }

  test('self-only coverage: up to the limit, deductible, and the excess reported', () => {
    const r = savingFromPay(input([hsa()], pay))
    expect(r.deposits.get(4)).toBe(L.hsaSelf)
    expect(r.employee).toBe(L.hsaSelf)
    expect(r.deductible).toBe(L.hsaSelf)
    expect(r.warnings).toEqual(['The HSA contribution is above this year’s limit; the excess isn’t contributed.'])
    expect(r.room.hsas).toEqual([{ person: 0, account: 4, room: 0 }])
  })

  test('family coverage, the catch-up from 55, and months covered', () => {
    const family = savingFromPay(input([hsa()], { ...pay, family: true }))
    expect(family.deposits.get(4)).toBe(Math.min(10_000, L.hsaFamily))
    const at55 = savingFromPay(input([hsa({ amount: 3_000 })], { ...pay, ages: [55, 45] }))
    expect(at55.room.hsas[0]!.room).toBeCloseTo(L.hsaSelf + L.hsaCatchUp55 - 3_000, 6)
    // Six months before Medicare: half the year's limit.
    const half = savingFromPay(input([hsa()], { ...pay, hsaMonths: [6, 12] }))
    expect(half.deposits.get(4)).toBeCloseTo(L.hsaSelf / 2, 6)
  })

  test('two HSA contributions share one limit, and the room left is after both', () => {
    const r = savingFromPay(input([hsa({ amount: 1_000 }), hsa({ account: 5, amount: 1_500 })], pay))
    expect(r.deposits.get(4)).toBe(1_000)
    expect(r.deposits.get(5)).toBe(1_500)
    expect(r.room.hsas.map((h) => h.room)).toEqual([L.hsaSelf - 2_500, L.hsaSelf - 2_500])
    expect(r.warnings).toEqual([])
  })

  test('nothing without pay', () => {
    expect(savingFromPay(input([hsa()])).deposits.size).toBe(0)
  })
})
