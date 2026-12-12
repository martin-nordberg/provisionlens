import { describe, expect, test } from 'bun:test'
import { annuitize } from '@/engine/cashflow/annuities.ts'
import type { YearTrace } from '@/engine/explain/trace.ts'
import { annuityFacts, planAnnuityRows } from '@/engine/model/incomeFromLedger.ts'
import type { LedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { validateRoles } from '@/ledger/roles/validate.ts'
import { Account, Annuity, type EngineHousehold } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// P17.3, FR-RET-11: an Annuity income account linked to the account that pays for it. The plan moves the money out
// in the month of the first payment, after the year's RMDs (the RMD for a year is figured on the prior year-end
// balance, Treas. Reg. 1.401(a)(9)-5, Q&A-3; annuitized money then leaves the base, 1.401(a)(9)-6), so nothing is
// counted twice. Payments from a deferred annuity are taxed by the exclusion ratio on the basis carried over (IRC
// 72(b), 72(c); IRS Pub. 939), from a traditional account in full (IRS Pub. 575).

const file = await (async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  return r.value
})()

const DA = Account.parse({
  type: 'deferred_annuity',
  id: 'fidelity',
  owner: 'person1',
  label: 'Fidelity annuity',
  balance: 200_000,
  basis: 120_000,
  return: { mean: 0, sd: 0 },
})

function run(
  annuity: Record<string, unknown> | null,
  extra = [DA],
  year = 2030,
  mutate: (f: EngineHousehold) => void = () => {},
) {
  const f: EngineHousehold = structuredClone(file)
  mutate(f)
  const s = f.scenarios[0]!
  s.accounts.push(...extra)
  s.income.annuities = annuity
    ? [Annuity.parse({ label: 'Income annuity', owner: 'person1', start: '2030-01', ...annuity })]
    : []
  const p = prepare(f, s.id)
  const trace: YearTrace = { year }
  const rows = runDeterministic(p, p.people[0].age.fraMonth, true, trace).rows!
  const at = (name: string) => p.accounts.findIndex((a) => a.label === name)
  return { prep: p, rows, row: (y: number) => rows.find((r) => r.year === y)!, data: trace.data!, at }
}

describe('annuitizing an account', () => {
  test('what’s taken and the payment’s scale', () => {
    expect(annuitize(200_000, null, null)).toEqual({ taken: 200_000, scale: 1 })
    expect(annuitize(200_000, null, 250_000)).toEqual({ taken: 200_000, scale: 0.8 })
    expect(annuitize(200_000, 150_000, 150_000)).toEqual({ taken: 150_000, scale: 1 })
    // A balance short of the amount used: what's there, and the payment scaled by it.
    expect(annuitize(90_000, 100_000, 100_000)).toEqual({ taken: 90_000, scale: 0.9 })
    expect(annuitize(90_000, 100_000, null)).toEqual({ taken: 90_000, scale: 1 })
  })

  test('the money moves once, in the first payment’s month, and pays from then on', () => {
    const r = run({ monthly: 1_000, fundedBy: 'fidelity' })
    const i = r.at('Fidelity annuity')
    expect(r.row(2029).endBalances[i]).toBeGreaterThan(190_000)
    expect(r.row(2030).annuitized).toEqual([
      { label: 'Income annuity', account: i, month: '2030-01', amount: expect.any(Number), monthly: 1_000 },
    ])
    expect(r.row(2030).endBalances[i]).toBe(0)
    expect(r.rows.filter((x) => x.annuitized).length).toBe(1)
    // Paid from the first payment: twelve payments in 2030 beyond what the plan had without it.
    const base = run(null)
    expect(r.row(2030).otherIncome - base.row(2030).otherIncome).toBeCloseTo(12_000, 6)
    expect(r.row(2029).otherIncome).toBeCloseTo(base.row(2029).otherIncome, 6)
  })

  test('the quote’s premium scales the payment by the amount taken', () => {
    const base = run(null)
    const r = run({ monthly: 1_000, fundedBy: 'fidelity', amountUsed: 100_000, quotePremium: 125_000 })
    const i = r.at('Fidelity annuity')
    expect(r.row(2030).annuitized?.[0]).toMatchObject({ amount: 100_000, monthly: 800 })
    expect(r.row(2030).otherIncome - base.row(2030).otherIncome).toBeCloseTo(9_600, 6)
    // The rest stays invested (less any withdrawals that year).
    expect(r.row(2030).endBalances[i]).toBeLessThanOrEqual(r.row(2029).endBalances[i]! - 100_000 + 0.01)
  })

  test('a deferred annuity’s basis carries over: payments are tax-free by the exclusion ratio until it’s recovered', () => {
    const r = run(
      { monthly: 1_000, fundedBy: 'fidelity', amountUsed: 100_000, qualified: true, exclusionRatio: 0.5 },
      [DA],
      2030,
    )
    // Funded by a deferred annuity, the annuity is non-qualified whatever it says.
    expect(r.prep.annuities.find((a) => a.label === 'Income annuity')).toMatchObject({ qualified: false })
    const base = run(null, [DA], 2030)
    // Half of each payment is tax-free.
    expect(r.data.otherTaxFree - base.data.otherTaxFree).toBeCloseTo(6_000, 6)
    // The basis carried is the account's in the share taken, and the exclusion stops once it's recovered.
    const carried = 120_000 * (100_000 / r.row(2029).endBalances[r.at('Fidelity annuity')]!)
    const full = Math.floor(carried / 6_000)
    const last = 2030 + full
    const freeIn = (y: number) =>
      run({ monthly: 1_000, fundedBy: 'fidelity', amountUsed: 100_000, exclusionRatio: 0.5 }, [DA], y).data
        .otherTaxFree - run(null, [DA], y).data.otherTaxFree
    expect(freeIn(last - 1)).toBeCloseTo(6_000, 6)
    expect(freeIn(last)).toBeCloseTo(carried - 6_000 * full, 4)
    expect(freeIn(last + 1)).toBeCloseTo(0, 6)
  })

  test('a traditional IRA’s annuity is fully taxable; the amount leaves the RMD base from the next year', () => {
    const named = (f: EngineHousehold) => {
      f.scenarios[0]!.accounts.find((a) => a.type === 'traditional_ira')!.id = 'ira'
    }
    const annuity = { start: '2037-01', monthly: 1_500, fundedBy: 'ira', amountUsed: 200_000, qualified: false }
    const with_ = run(annuity, [], 2037, named)
    const without = run(null, [], 2037, named)
    expect(with_.prep.annuities.find((a) => a.label === 'Income annuity')).toMatchObject({ qualified: true })
    expect(with_.data.otherTaxFree).toBeCloseTo(without.data.otherTaxFree, 6)
    // Owner born 1961: RMDs from 75 (2036). 2037's RMD is on the year-end balance before the move.
    const at = without.at('Traditional IRA (Person 1)')
    expect(with_.row(2037).required[at]).toBeCloseTo(without.row(2037).required[at]!, 6)
    expect(with_.row(2038).required[at]!).toBeLessThan(without.row(2038).required[at]! * 0.8)
  })

  test('an owner who dies before the first payment never buys it; the account stays', () => {
    const f = run({ monthly: 1_000, fundedBy: 'fidelity', start: '2099-01' })
    expect(f.rows.some((x) => x.annuitized)).toBe(false)
  })
})

describe('the link in the ledger', () => {
  const acct = (id: string, role: string, roleAttrs: object, acctType = 'INCOME') =>
    ({ id, name: id, role, roleAttrs, acctType }) as never
  const facts = (accounts: unknown[]) =>
    ({
      accounts,
      lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
    }) as unknown as Pick<LedgerFacts, 'accounts' | 'lastYear'>

  test('a linked annuity’s facts carry the link, the amount used and the quote’s premium, in dollars', () => {
    const accts = [
      acct('fidelity', 'deferred-annuity', { owner: 'person1', basis: 12_000_000 }, 'ASSET'),
      acct('spia', 'annuity', {
        owner: 'person1',
        monthly: 100_000,
        startDate: '2030-01-01',
        fundedBy: 'fidelity',
        amountUsed: 10_000_000,
        quotePremium: 12_500_000,
      }),
    ]
    expect(annuityFacts(accts[1]!, facts(accts))).toMatchObject({
      fundedBy: 'fidelity',
      fundedByRole: 'deferred-annuity',
      amountUsed: 100_000,
      quotePremium: 125_000,
    })
    const row = planAnnuityRows(
      { income: { annuities: [], streams: [] }, ledgerAccounts: 'all' } as never,
      facts(accts),
    )
    expect(row[0]!.annuity).toMatchObject({
      fundedBy: 'fidelity',
      qualified: false,
      amountUsed: 100_000,
      quotePremium: 125_000,
    })
  })

  test('an annuity whose own facts disagree with its link is a role-map problem with the fix named', () => {
    const issues = validateRoles([
      { id: 'ira', name: 'IRA', acctType: 'ASSET', role: 'traditional-ira', attrs: { owner: 'person1' } },
      { id: 'fid', name: 'Fidelity', acctType: 'ASSET', role: 'deferred-annuity', attrs: { owner: 'person1' } },
      {
        id: 'a',
        name: 'From IRA',
        acctType: 'INCOME',
        role: 'annuity',
        attrs: { fundedBy: 'ira', nonQualified: true },
      },
      { id: 'b', name: 'From Fidelity', acctType: 'INCOME', role: 'annuity', attrs: { fundedBy: 'fid', basis: 100 } },
    ]).filter((i) => i.code === 'annuity-mismatch')
    expect(issues.map((i) => [i.acctIds[0], i.attr, i.severity])).toEqual([
      ['a', 'nonQualified', 'error'],
      ['b', 'basis', 'error'],
      ['b', 'exclusionRatio', 'warning'],
    ])
    expect(issues[0]!.message).toContain('Clear Bought with after-tax money')
  })
})
