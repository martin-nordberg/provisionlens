import { describe, expect, test } from 'bun:test'
import { ym } from '@/engine/core/dates.ts'
import { engineAccountFor, type LedgerSnapshot, planAccountRows } from '@/engine/model/fromLedger.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { deterministicDraws } from '@/engine/sim/deterministic.ts'
import { runPath } from '@/engine/sim/path.ts'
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
