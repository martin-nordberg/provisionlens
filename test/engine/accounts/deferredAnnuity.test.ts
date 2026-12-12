import { describe, expect, test } from 'bun:test'
import { additionalTaxRate, taxablePart, withdrawDeferredAnnuity } from '@/engine/accounts/deferredAnnuity.ts'
import { ym } from '@/engine/core/dates.ts'
import type { YearTrace } from '@/engine/explain/trace.ts'
import { engineAccountFor, type LedgerSnapshot, planAccountRows } from '@/engine/model/fromLedger.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { deterministicDraws, runDeterministic } from '@/engine/sim/deterministic.ts'
import { runPath } from '@/engine/sim/path.ts'
import { emptyFederalInput, federalEvaluator } from '@/engine/tax/federal.ts'
import {
  completeOrder,
  type SolverAccount,
  type SolverKind,
  solveWithdrawals,
  type TaxFn,
  taxDelta,
} from '@/engine/withdraw/solver.ts'
import { attrProblems } from '@/ledger/roles/attributes.ts'
import { suggestRoles } from '@/ledger/roles/suggest.ts'
import { Account, type EngineHousehold } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// P17.1, FR-RET-10: a non-qualified deferred annuity grows tax-deferred at its return less its fee, with no RMDs
// (IRC §72(s) sets only after-death rules; the lifetime RMD rules of §401(a)(9) don't reach it), passes to the
// surviving spouse at the first death, and keeps its basis at the second: heirs owe income tax on the gain (IRC §691,
// "income in respect of a decedent"; IRS Pub. 575, "Death benefits"), with no step-up (IRC §1014(c)).

const file = await (async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  return r.value
})()

const ledgerAcct = (role: string, roleAttrs: object, acctType = 'ASSET') =>
  ({ id: 'acctannuity', name: 'Fidelity annuity', role, roleAttrs, acctType }) as never

describe('the deferred annuity role', () => {
  test('has one owner, a basis in cents and a yearly fee', () => {
    expect(attrProblems('deferred-annuity', { owner: 'person1', basis: 12_000_000, fee: 0.0125 })).toEqual([])
    expect(attrProblems('deferred-annuity', { owner: 'joint' }).map((p) => p.attr)).toEqual(['owner'])
    expect(attrProblems('deferred-annuity', { basis: 1.5 }).map((p) => p.attr)).toEqual(['basis'])
    expect(attrProblems('deferred-annuity', { costBasis: 100 }).map((p) => p.attr)).toEqual(['costBasis'])
  })

  test('the role map suggests it for an asset account named "annuity", and Annuity for an income account', () => {
    const s = suggestRoles([
      { id: 'a', name: 'Fidelity variable annuity', acctType: 'ASSET', role: 'other-asset', categoryPath: [] },
      { id: 'b', name: 'Annuity payments', acctType: 'INCOME', role: 'other-income', categoryPath: [] },
    ])
    expect(s.map((x) => x.role)).toEqual(['deferred-annuity', 'annuity'])
  })
})

describe('the deferred annuity account', () => {
  test('comes from the ledger with its owner, basis in dollars and fee', () => {
    const a = engineAccountFor(
      ledgerAcct('deferred-annuity', { owner: 'person2', basis: 12_000_000, fee: 0.0125 }),
      2e5,
    )
    expect(a).toEqual({
      type: 'deferred_annuity',
      owner: 'person2',
      ledgerAcctId: 'acctannuity',
      balance: 200_000,
      basis: 120_000,
      fee: 0.0125,
    } as never)
    // Without a basis it's still in the plan; the role map asks for it.
    expect(engineAccountFor(ledgerAcct('deferred-annuity', {}), 1)).toMatchObject({ type: 'deferred_annuity' })
    expect(attrProblems('deferred-annuity', {})).toEqual([])
  })

  test('a scenario can override its basis; otherwise the ledger’s is used', () => {
    const ledger: LedgerSnapshot = {
      accounts: [ledgerAcct('deferred-annuity', { owner: 'person1', basis: 12_000_000 })],
      balances: new Map([['acctannuity', 20_000_000]]),
      asOf: '2026-12-31',
    }
    const derived = planAccountRows({ accounts: [], ledgerAccounts: 'all' }, ledger)
    expect(derived[0]!.account).toMatchObject({ type: 'deferred_annuity', balance: 200_000, basis: 120_000 })
    expect(derived[0]!.ledger?.basis).toBe(120_000)
    const stored = Account.parse({ type: 'deferred_annuity', owner: 'person1', basis: 1 })
    const entry = { ...stored, ledgerAcctId: 'acctannuity', balance: undefined }
    const linked = planAccountRows({ accounts: [entry as never], ledgerAccounts: 'all' }, ledger)
    expect(linked[0]!.account).toMatchObject({ basis: 120_000 })
    expect(linked[0]!.basisOverridden).toBeUndefined()
    const overridden = planAccountRows(
      { accounts: [{ ...entry, override: { basis: 90_000 } } as never], ledgerAccounts: 'all' },
      ledger,
    )
    expect(overridden[0]!.account).toMatchObject({ basis: 90_000 })
    expect(overridden[0]!.basisOverridden).toBe(true)
  })
})

function run(annuity: boolean, deathMonth?: [number, number]) {
  const f: EngineHousehold = structuredClone(file)
  if (annuity)
    f.scenarios[0]!.accounts.push(
      Account.parse({
        type: 'deferred_annuity',
        owner: 'person1',
        label: 'Annuity',
        balance: 200_000,
        basis: 120_000,
        return: { mean: 0.06, sd: 0.1 },
        fee: 0.01,
      }),
    )
  const p = prepare(f, f.scenarios[0]!.id)
  const draws = deterministicDraws(p)
  if (deathMonth) draws.deathMonth = deathMonth as [number, number]
  const r = runPath(p, p.people[0].age.fraMonth, draws, { recordRows: true })
  return { prep: p, draws, rows: r.rows!, summary: r.summary }
}

describe('the deferred annuity in the plan', () => {
  test('grows at its return less its fee, with no tax, no RMD and no withdrawal', () => {
    const base = run(false)
    const r = run(true)
    const i = r.prep.accounts.findIndex((a) => a.kind === 'deferred_annuity')
    const ret = r.draws.returns[i]![0]! - 0.01
    expect(r.rows[0]!.endBalances[i]).toBeCloseTo(200_000 * (1 + ret), 6)
    for (const [k, row] of r.rows.entries()) {
      if (k > 20) break
      expect(row.totalTax).toBeCloseTo(base.rows[k]!.totalTax, 6)
      expect(row.required[i]).toBe(0)
      expect(row.withdrawals[i]).toBe(0)
    }
  })

  test('passes to the survivor, then to heirs with its basis: they pay tax on the gain', () => {
    // Person 1 dies in 2028, Person 2 at the end of 2029: the plan ends with the account in the estate.
    const deaths: [number, number] = [ym(2028, 6), ym(2029, 12)]
    const base = run(false, deaths)
    const r = run(true, deaths)
    const i = r.prep.accounts.findIndex((a) => a.kind === 'deferred_annuity')
    const last = r.rows.at(-1)!
    expect(last.year).toBe(2029)
    const value = last.endBalances[i]!
    const heirRate = r.prep.scenario.assumptions.heirTaxRate
    const afterTax = value - (value - 120_000) * heirRate
    expect((r.summary.terminalRealAfterTax - base.summary.terminalRealAfterTax) * last.price).toBeCloseTo(afterTax, 4)
    expect(r.summary.terminalNominal - base.summary.terminalNominal).toBeCloseTo(value, 4)
  })
})

// P17.2, FR-RET-10, FR-TAX-14: withdrawals. Gains first (IRC 72(e)(2)(B)), a 10% additional tax on the taxable part
// before 59½ (IRC 72(q)(1), (2)(A)), net investment income (IRC 1411(c)(1)(A)(i)); IRS Pub. 575,
// https://www.irs.gov/publications/p575. SC's retirement income deduction covers qualified plans only (SC Code
// 12-6-1170(A)(2), https://www.scstatehouse.gov/code/t12c006.php).

const sacct = (kind: SolverAccount['kind'], available: number, over: Partial<SolverAccount> = {}): SolverAccount => ({
  kind,
  owner: 0,
  available,
  gainFrac: 0,
  reserve: 0,
  penaltyRate: 0,
  ...over,
})
// Flat 20% on ordinary income (a deferred annuity's gain included) and 15% on gains.
const flat: TaxFn = (d) => {
  const ord = d.ordinaryByPerson[0] + d.ordinaryByPerson[1] + d.annuityGain
  return { total: 0.2 * ord + 0.15 * d.ltcg + d.penalty, ordinaryTaxable: ord, magi: ord + d.ltcg }
}

describe('deferred annuity withdrawals', () => {
  test('gains first, then basis; after the gains are used up a withdrawal is tax-free', () => {
    expect(taxablePart(30_000, 200_000, 180_000)).toBe(20_000)
    expect(taxablePart(10_000, 200_000, 120_000)).toBe(10_000)
    const a = { balance: 200_000, basis: 180_000 }
    expect(withdrawDeferredAnnuity(a, 30_000)).toEqual({ amount: 30_000, gain: 20_000, basis: 10_000 })
    expect(a).toEqual({ balance: 170_000, basis: 170_000 })
    expect(withdrawDeferredAnnuity(a, 5_000)).toEqual({ amount: 5_000, gain: 0, basis: 5_000 })
    expect(taxDelta([sacct('deferred_annuity', 1e5, { gain: 0 })], [5_000]).annuityGain).toBe(0)
  })

  test('the additional tax at 59, not at 60', () => {
    expect(additionalTaxRate(59)).toBe(0.1)
    expect(additionalTaxRate(60)).toBe(0)
    const d = taxDelta([sacct('deferred_annuity', 1e5, { gain: 8_000, penaltyRate: 0.1 })], [10_000])
    expect(d).toMatchObject({ annuityGain: 8_000, penalty: 800, ordinaryByPerson: [0, 0] })
  })

  test('NIIT on the taxable part above the threshold', () => {
    const i = { ...emptyFederalInput(2026, 'mfj'), ordinary: 245_000 }
    const ev = federalEvaluator(i)
    expect(ev(10_000, 0, undefined, 10_000).niit).toBeCloseTo(0.038 * 5_000, 6)
    expect(ev(4_000, 0, undefined, 4_000).niit).toBe(0)
  })

  test('conventional: after taxable, before traditional', () => {
    const accounts = [sacct('traditional', 1e5), sacct('deferred_annuity', 1e5, { gain: 1e4 }), sacct('taxable', 5_000)]
    const r = solveWithdrawals({
      accounts,
      strategy: { kind: 'conventional' },
      inflows: 0,
      spending: 30_000,
      tax: flat,
    })
    const [trad, annuity, taxable] = r.withdrawals
    expect(taxable).toBeCloseTo(5_000, 6)
    // 25,000 more: 10,000 of gain taxed at 20%, so 27,000 drawn nets 25,000.
    expect(annuity).toBeCloseTo(27_000, 0)
    expect(trad).toBe(0)
  })

  test('custom: a saved order without the kind draws it after taxable', () => {
    expect(completeOrder(['cash', 'taxable', 'roth', 'traditional'])).toEqual([
      'cash',
      'taxable',
      'deferred_annuity',
      'roth',
      'traditional',
      'inherited_traditional',
      'inherited_roth',
      'hsa',
    ])
    expect(completeOrder(['roth', 'deferred_annuity'])[1]).toBe('deferred_annuity')
    const accounts = [sacct('roth', 1e5), sacct('deferred_annuity', 1e5, { gain: 0 })]
    const order: SolverKind[] = ['roth']
    const r = solveWithdrawals({ accounts, strategy: { kind: 'custom', order }, inflows: 0, spending: 1e4, tax: flat })
    expect(r.withdrawals).toEqual([1e4, 0])
  })

  test('bracket-fill: gains fill the bracket with traditional; basis-only money is drawn like cash', () => {
    const strategy = { kind: 'bracket_fill' as const, bracketTop: 15_000, magiCap: Number.POSITIVE_INFINITY }
    // Gains count against the bracket with traditional withdrawals: 10,000 traditional + 5,000 of gain fill it.
    const filled = solveWithdrawals({
      accounts: [sacct('traditional', 10_000), sacct('deferred_annuity', 1e5, { gain: 5_000 }), sacct('roth', 1e5)],
      strategy,
      inflows: 0,
      spending: 40_000,
      tax: flat,
    })
    const [trad, annuity, roth] = filled.withdrawals
    expect(trad).toBeCloseTo(10_000, 0)
    // Its gain in the bracket pass, then its basis (the gains used up) before Roth.
    expect(annuity).toBeGreaterThan(5_000)
    expect(trad! + annuity! + roth! - filled.tax.total).toBeCloseTo(40_000, 0)
    expect(filled.tax.ordinaryTaxable).toBeCloseTo(15_000, 0)
    // With the gain already gone, the annuity is drawn right after cash, ahead of taxable and Roth.
    const basisOnly = solveWithdrawals({
      accounts: [sacct('taxable', 1e5), sacct('deferred_annuity', 1e5, { gain: 0 }), sacct('roth', 1e5)],
      strategy,
      inflows: 0,
      spending: 20_000,
      tax: flat,
    })
    expect(basisOnly.withdrawals).toEqual([0, 20_000, 0])
  })

  test('proportional: drawn with the rest, taxed gains first', () => {
    const r = solveWithdrawals({
      accounts: [sacct('roth', 1e5), sacct('deferred_annuity', 1e5, { gain: 1e5 })],
      strategy: { kind: 'proportional' },
      inflows: 0,
      spending: 18_000,
      tax: flat,
    })
    expect(r.withdrawals[0]).toBeCloseTo(r.withdrawals[1]!, 6)
    expect(r.tax.total).toBeCloseTo(0.2 * r.withdrawals[1]!, 4)
  })
})

describe('deferred annuity withdrawals in the plan', () => {
  // A retired couple whose only savings besides cash are the annuity: the plan draws it, taxed gains first.
  function retiree(age: number) {
    const f: EngineHousehold = structuredClone(file)
    const s = f.scenarios[0]!
    s.strategy.withdrawal = 'conventional'
    s.accounts = [
      Account.parse({ type: 'cash', owner: 'joint', balance: 0, label: 'Cash' }),
      Account.parse({
        type: 'deferred_annuity',
        owner: 'person1',
        label: 'Annuity',
        balance: 2_000_000,
        basis: 1_000_000,
        return: { mean: 0, sd: 0 },
      }),
    ]
    s.accounts[1]!.id = 'annuity'
    s.inheritances = []
    s.goals = []
    f.household.people.person1.birthDate = `${2027 - age}-03-01`
    const p = prepare(f, s.id)
    const trace: YearTrace = { year: 2027 }
    const rows = runDeterministic(p, p.people[0].age.fraMonth, true, trace).rows!
    return { row: rows[0]!, data: trace.data! }
  }

  test('a year’s withdrawal is taxed gains first: ordinary income, NII, and the additional tax at 59', () => {
    const at59 = retiree(59)
    const at60 = retiree(60)
    const w = at59.row.withdrawals[1]!
    expect(w).toBeGreaterThan(0)
    expect(at59.data.annuityWithdrawals).toEqual([{ account: 1, amount: w, gain: w, basis: 0, additionalTax: 0.1 * w }])
    expect(at59.data.tax.extraNii).toBeCloseTo(w, 6)
    expect(at60.data.annuityWithdrawals?.[0]?.additionalTax).toBe(0)
    // The additional tax is in the year's total.
    expect(at59.row.totalTax - at59.row.federalTax - at59.row.stateTax - at59.row.payrollTax).toBeCloseTo(0.1 * w, 2)
  })

  test('SC taxes the gain without the retirement income deduction', () => {
    const r = retiree(66)
    expect(r.data.tax.state.code).toBe('SC')
    expect(r.data.tax.state.retirement).toEqual([0, 0])
    expect(r.data.tax.state.agi).toBeGreaterThan(0)
  })
})
