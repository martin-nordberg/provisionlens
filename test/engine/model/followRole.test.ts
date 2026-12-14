import { describe, expect, test } from 'bun:test'
import { type LedgerSnapshot, planAccountRows } from '@/engine/model/fromLedger.ts'
import { Account, type PlanAccountT } from '@/schema/model.ts'

// FR-LED-5 [P19.1]: a scenario's entry for a ledger account follows the account's role: its kind and owner are the
// role's, always; a change of kind keeps the entry's return and fee and says so.

const ledgerAcct = (role: string, roleAttrs: object, acctType = 'ASSET') =>
  ({ id: 'acctira', name: 'Fidelity', role, roleAttrs, acctType }) as LedgerSnapshot['accounts'][number]

const snapshot = (role: string, roleAttrs: object, acctType = 'ASSET'): LedgerSnapshot => ({
  accounts: [ledgerAcct(role, roleAttrs, acctType)],
  balances: new Map([['acctira', 20_000_000]]),
  asOf: '2026-12-31',
})

/** The scenario's entry as it was stored while the account was a traditional IRA of person 1's. */
const stored: PlanAccountT = {
  ...(Account.parse({
    type: 'traditional_ira',
    owner: 'person1',
    return: { preset: 'aggressive', mean: 0.08 },
    fee: 0.004,
  }) as object),
  ledgerAcctId: 'acctira',
} as PlanAccountT

describe('a linked account follows its role', () => {
  test('the same kind keeps the scenario’s settings', () => {
    const [row] = planAccountRows({ accounts: [stored] }, snapshot('traditional-ira', { owner: 'person1' }))
    expect(row!.account).toMatchObject({ type: 'traditional_ira', owner: 'person1', fee: 0.004, balance: 200_000 })
    expect(row!.roleChanged).toBeUndefined()
  })

  test('the owner is the role’s', () => {
    const [row] = planAccountRows({ accounts: [stored] }, snapshot('traditional-ira', { owner: 'person2' }))
    expect(row!.account).toMatchObject({ type: 'traditional_ira', owner: 'person2' })
    expect(row!.roleChanged).toBeUndefined()
  })

  test('another kind is the role’s account, with the entry’s return and fee, and says what it was', () => {
    const [row] = planAccountRows(
      { accounts: [stored] },
      snapshot('deferred-annuity', { owner: 'person1', basis: 12_000_000 }),
    )
    expect(row!.account).toEqual({
      type: 'deferred_annuity',
      owner: 'person1',
      ledgerAcctId: 'acctira',
      balance: 200_000,
      basis: 120_000,
      return: { preset: 'aggressive', mean: 0.08 },
      fee: 0.004,
    } as never)
    expect(row!.roleChanged).toEqual({ from: 'traditional_ira' })
    expect(row!.storedIndex).toBe(0)
  })

  test('the role’s fee replaces the entry’s when the role gives one', () => {
    const [row] = planAccountRows(
      { accounts: [stored] },
      snapshot('deferred-annuity', { owner: 'person1', fee: 0.012 }),
    )
    expect(row!.account).toMatchObject({ fee: 0.012 })
  })

  test('a role the plan doesn’t model takes the account out of the plan', () => {
    expect(planAccountRows({ accounts: [stored] }, snapshot('other-asset', {}))).toEqual([])
  })
})
