import { describe, expect, test } from 'bun:test'
import { drawRoth, earlyDistributionRate } from '@/engine/accounts/earlyDistributions.ts'
import { leftWorkYear, prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { type SolverAccount, solveWithdrawals, type TaxFn } from '@/engine/withdraw/solver.ts'
import { Account, type EngineHousehold, Work } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// FR-TAX-15 (code review 2026-12-15, C1): the 10% additional tax on early distributions, IRC 72(t)(1), on the part
// of a distribution included in income before 59½ (72(t)(2)(A)(i)); not for a beneficiary after the owner's death
// (72(t)(2)(A)(ii)), nor from an employer plan after separation from service in or after the year of reaching 55
// (72(t)(2)(A)(v), not IRAs: 72(t)(3)(A)). A Roth IRA pays out contributions first (IRC 408A(d)(4)(B), Treas. Reg.
// 1.408A-6 Q&A 8). IRS Pub. 590-B, https://www.irs.gov/publications/p590b; Topic No. 558,
// https://www.irs.gov/taxtopics/tc558.

const owner = (age: number, leftWorkYear: number | null) => ({ age, birthYear: 2030 - age, leftWorkYear })

describe('the early-distribution rate', () => {
  test('10% on a traditional account or a Roth before 59½, none from the year the owner is 60', () => {
    for (const kind of ['traditional', 'roth'] as const) {
      expect(earlyDistributionRate({ kind }, owner(52, 2025), 2030)).toBe(0.1)
      expect(earlyDistributionRate({ kind }, owner(59, 2025), 2030)).toBe(0.1)
      expect(earlyDistributionRate({ kind }, owner(60, 2025), 2030)).toBe(0)
    }
  })

  test('none for inherited accounts, other kinds, or an account taken over at a death', () => {
    for (const kind of ['inherited_traditional', 'inherited_roth', 'taxable', 'cash'] as const)
      expect(earlyDistributionRate({ kind }, owner(40, null), 2030)).toBe(0)
    expect(earlyDistributionRate({ kind: 'traditional', tookOver: true }, owner(40, null), 2030)).toBe(0)
  })

  test('a 401(k) is free once its owner left work in or after the year they turned 55; an IRA is not', () => {
    // Born 1975: 55 in 2030.
    const at = (left: number | null, year: number, employerPlan: boolean) =>
      earlyDistributionRate(
        { kind: 'traditional', employerPlan },
        { age: year - 1975, birthYear: 1975, leftWorkYear: left },
        year,
      )
    expect(at(2030, 2030, true)).toBe(0)
    expect(at(2030, 2032, true)).toBe(0)
    expect(at(2029, 2032, true)).toBe(0.1) // left at 54
    expect(at(2031, 2030, true)).toBe(0.1) // still working
    expect(at(null, 2032, true)).toBe(0.1)
    expect(at(2030, 2032, false)).toBe(0.1)
  })

  test('the year an adult leaves work: the planned retirement, else the last year with earnings when not paid now', () => {
    const record = [
      { year: 2018, amount: 50_000 },
      { year: 2019, amount: 0 },
    ]
    expect(leftWorkYear({ salary: 80_000, retireAt: '2031-06' }, record, [])).toBe(2031)
    expect(leftWorkYear({ salary: 80_000 }, record, [])).toBeNull()
    expect(leftWorkYear({ salary: 0 }, record, [])).toBe(2018)
    expect(leftWorkYear({ salary: 0 }, record, [{ year: 2027, wages: 1, selfEmployment: 0 }])).toBe(2027)
    expect(leftWorkYear({ salary: 0 }, [], [])).toBeNull()
  })
})

describe('Roth withdrawals', () => {
  test('come from contributions first, then earnings', () => {
    const a = { balance: 100_000, earnings: 30_000 }
    expect(drawRoth(a, 50_000)).toBe(0)
    expect(a).toEqual({ balance: 50_000, earnings: 30_000 })
    expect(drawRoth(a, 30_000)).toBe(10_000)
    expect(a).toEqual({ balance: 20_000, earnings: 20_000 })
  })
})

const acct = (kind: SolverAccount['kind'], available: number, over: Partial<SolverAccount> = {}): SolverAccount => ({
  kind,
  owner: 0,
  available,
  gainFrac: 0,
  reserve: 0,
  penaltyRate: 0,
  ...over,
})
const flat: TaxFn = (d) => {
  const ord = d.ordinaryByPerson[0] + d.ordinaryByPerson[1]
  return { total: 0.2 * ord + 0.15 * d.ltcg + d.penalty, ordinaryTaxable: ord, magi: ord + d.ltcg }
}

describe('the solver before 59½', () => {
  test('a traditional withdrawal pays the 10% on top of its income tax', () => {
    const r = solveWithdrawals({
      accounts: [acct('traditional', 1e6, { penaltyRate: 0.1 })],
      strategy: { kind: 'conventional' },
      inflows: 0,
      spending: 54_000,
      tax: flat,
    })
    // 30% in all: 54,000 / 0.7.
    expect(r.withdrawals[0]).toBeCloseTo(54_000 / 0.7, -1)
  })

  test('draws penalty-free money first: a Roth’s contributions before a penalized traditional account', () => {
    const accounts = [
      acct('traditional', 1e6, { penaltyRate: 0.1 }),
      acct('roth', 100_000, { penaltyRate: 0.1, gain: 60_000 }),
    ]
    const r = solveWithdrawals({
      accounts,
      strategy: { kind: 'conventional' },
      inflows: 0,
      spending: 50_000,
      tax: flat,
    })
    expect(r.withdrawals[1]).toBeCloseTo(40_000, 4)
    expect(r.withdrawals[0]).toBeCloseTo(10_000 / 0.7, -1)
  })

  test('a Roth’s earnings, once reached, are income with the 10%', () => {
    const r = solveWithdrawals({
      accounts: [acct('roth', 100_000, { penaltyRate: 0.1, gain: 60_000 })],
      strategy: { kind: 'conventional' },
      inflows: 0,
      spending: 61_000,
      tax: flat,
    })
    // 40,000 of contributions, then earnings at 30%: 21,000 net needs 30,000.
    expect(r.withdrawals[0]).toBeCloseTo(70_000, -1)
    expect(r.tax.total).toBeCloseTo(9_000, -1)
  })

  test('filling a bracket uses only withdrawals without the 10%', () => {
    const r = solveWithdrawals({
      accounts: [acct('traditional', 1e6, { penaltyRate: 0.1 }), acct('taxable', 1e6)],
      strategy: { kind: 'bracket_fill', bracketTop: 50_000, magiCap: Number.POSITIVE_INFINITY },
      inflows: 0,
      spending: 40_000,
      tax: flat,
    })
    expect(r.withdrawals[0]).toBe(0)
    expect(r.withdrawals[1]).toBeCloseTo(40_000, 4)
  })
})

const file = await (async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  return r.value
})()

describe('early withdrawals in the plan', () => {
  // An early retiree whose only savings are a traditional account: the plan draws it in 2027.
  function retiree(age: number, type: 'traditional_ira' | 'traditional_401k', retireAt: string) {
    const f: EngineHousehold = structuredClone(file)
    const s = f.scenarios[0]!
    s.strategy.withdrawal = 'conventional'
    s.strategy.rothConversions.enabled = false
    s.accounts = [
      Account.parse({ type: 'cash', owner: 'joint', balance: 0, label: 'Cash' }),
      Account.parse({ type, owner: 'person1', label: 'Savings', balance: 2_000_000, return: { mean: 0, sd: 0 } }),
    ]
    s.inheritances = []
    s.goals = []
    s.work.person1 = Work.parse({ retireAt })
    f.household.people.person1.birthDate = `${2027 - age}-03-01`
    const p = prepare(f, s.id)
    const rows = runDeterministic(p, p.people[0].age.fraMonth, true).rows!
    const row = rows[0]!
    return { w: row.withdrawals[1]!, extra: row.totalTax - row.federalTax - row.stateTax - row.payrollTax }
  }

  test('at 52, a traditional IRA withdrawal pays 10% more; at 60 it doesn’t', () => {
    const at52 = retiree(52, 'traditional_ira', '2026-06')
    expect(at52.w).toBeGreaterThan(0)
    expect(at52.extra).toBeCloseTo(0.1 * at52.w, 2)
    expect(retiree(60, 'traditional_ira', '2026-06').extra).toBeCloseTo(0, 6)
  })

  test('the Rule of 55: a 401(k) is free after leaving work at 56, not after leaving at 50', () => {
    // Born 1970 (57 in 2027): left in 2026 at 56, or in 2020 at 50.
    expect(retiree(57, 'traditional_401k', '2026-06').extra).toBeCloseTo(0, 6)
    const early = retiree(57, 'traditional_401k', '2020-06')
    expect(early.extra).toBeCloseTo(0.1 * early.w, 2)
    // An IRA has no such exception.
    const ira = retiree(57, 'traditional_ira', '2026-06')
    expect(ira.extra).toBeCloseTo(0.1 * ira.w, 2)
  })
})
