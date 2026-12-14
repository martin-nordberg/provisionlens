import { describe, expect, test } from 'bun:test'
import { assemblePlan } from '@/engine/model/assemble.ts'
import { balanceDate, defaultBaseDate, planAccountRows } from '@/engine/model/fromLedger.ts'
import { leaveOutUnlisted } from '@/engine/model/leaveOutUnlisted.ts'
import { loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { CURRENT_SCHEMA_VERSION, PlanDocument } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// FR-LED-5, FR-LED-6, FR-ROLE-7, FR-ROLE-11, FR-HH-7, NFR-TEST-15: the plan's accounts come from ledger roles and
// balances; names and categories don't matter.

const id = (p: string, n: string) => `${p}${n.padEnd(24, '0').slice(0, 24)}`
const ASSETS = 'actgassets000000000000000000'
const NW = 'acctnetworth0000000000000000'

async function ledger() {
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'T' })
  const s = new LedgerSession(f.store, f.origId, () => {})
  const acct = (key: string, role: string, roleAttrs: object = {}) => ({
    entity: 'accounts',
    method: 'createAccount',
    input: { id: id('acct', key), parentCtgId: id('actg', 'bank'), acctType: 'ASSET', name: key, role, roleAttrs },
  })
  const open = (key: string, cents: number) => ({
    entity: 'transactions',
    method: 'createTransaction',
    input: {
      id: id('trxn', key),
      date: '2026-06-01',
      description: 'Opening',
      entries: [
        { acctId: id('acct', key), debit: cents, credit: 0 },
        { acctId: NW, debit: 0, credit: cents },
      ],
    },
  })
  await s.commandBatch([
    {
      entity: 'accountCategories',
      method: 'createAccountCategory',
      input: { id: id('actg', 'bank'), parentCtgId: ASSETS, acctType: 'ASSET', name: 'Bank' },
    },
    {
      entity: 'accountCategories',
      method: 'createAccountCategory',
      input: { id: id('actg', 'other'), parentCtgId: ASSETS, acctType: 'ASSET', name: 'Other' },
    },
    acct('checking', 'checking'),
    acct('roth', 'roth-ira', { owner: 'person1' }),
    acct('k401', 'traditional-employer-plan', { owner: 'person2' }),
    acct('stuff', 'other-asset'),
    acct('inherited', 'inherited-traditional-ira', { owner: 'person1' }),
    open('checking', 2_500_000),
    open('roth', 15_000_000),
    open('k401', 30_000_000),
    open('stuff', 100_000),
    open('inherited', 5_000_000),
  ])
  // The ledger's facts the day before the plan's base date, 2027-01.
  const facts = () => loadLedgerFacts(f.store.svcs, '2027-01')
  return { s, facts }
}

const plan = PlanDocument.parse({
  schemaVersion: CURRENT_SCHEMA_VERSION,
  household: {
    baseDate: '2027-01',
    people: {
      person1: { birthDate: '1962-05-01', sex: 'male', ss: { status: 'not_claiming' } },
      person2: {
        birthDate: '1963-07-01',
        sex: 'female',
        ss: { status: 'claiming', currentMonthly: 1500, claimedDate: '2025-07' },
      },
    },
  },
  scenarios: [
    {
      id: 'base',
      name: 'Base',
      accounts: [
        // An assumption about a ledger account: its return.
        {
          type: 'roth_ira',
          owner: 'person1',
          ledgerAcctId: id('acct', 'roth'),
          return: { preset: 'aggressive' },
        },
        // A planned account: in the plan only.
        { type: 'roth_401k', owner: 'person2', label: 'Future Roth 401(k)', balance: 0 },
      ],
      expenses: { items: [{ label: 'Living', annual: 50000, start: '2027-01', perPerson: true }] },
      assumptions: { mortality: { mode: 'fixed' } },
    },
  ],
})

describe('plan accounts from the ledger', () => {
  test('accounts in modeled roles, with ledger balances; assumptions and planned accounts kept', async () => {
    const { facts } = await ledger()
    const accounts = assemblePlan(plan, await facts()).scenarios[0]!.accounts
    const brief = accounts.map((a) => [a.type, 'owner' in a ? a.owner : a.beneficiary, a.balance])
    expect(brief).toEqual([
      ['roth_ira', 'person1', 150000],
      ['roth_401k', 'person2', 0],
      ['cash', 'joint', 25000],
      ['traditional_401k', 'person2', 300000],
    ])
    expect(accounts[0]!.type === 'roth_ira' && accounts[0]!.return.preset).toBe('aggressive')
    // The generic "other asset" role and the inherited IRA without its original owner's dates are left out.
    expect(accounts.length).toBe(4)
  })

  test('the upgrade to schema 13 leaves out what a linked-only scenario didn’t list; included again, it joins', async () => {
    const { facts } = await ledger()
    const f = await facts()
    // Schema 12's `ledgerAccounts: 'linked'` gave this scenario only its listed accounts: the Roth IRA and a planned
    // Roth 401(k). The upgrade keeps exactly those [P19.2].
    const upgraded = structuredClone(plan)
    expect(leaveOutUnlisted(upgraded.scenarios[0]!, f)).toEqual(['checking', 'k401'])
    expect(assemblePlan(upgraded, f).scenarios[0]!.accounts.map((a) => a.type)).toEqual(['roth_ira', 'roth_401k'])
    const rows = planAccountRows(upgraded.scenarios[0]!, f)
    expect(rows.filter((r) => !r.included).map((r) => r.ledger?.name)).toEqual(['checking', 'k401'])
    // Upgrading again changes nothing.
    expect(leaveOutUnlisted(upgraded.scenarios[0]!, f)).toEqual([])
    // Included again, an account is in the plan.
    const k401 = upgraded.scenarios[0]!.accounts.find((a) => a.ledgerAcctId === id('acct', 'k401'))!
    delete k401.included
    expect(assemblePlan(upgraded, f).scenarios[0]!.accounts.map((a) => a.type)).toContain('traditional_401k')
  })

  test('a scenario can override a ledger balance', async () => {
    const { facts } = await ledger()
    const override = structuredClone(plan)
    override.scenarios[0]!.accounts[0] = { ...override.scenarios[0]!.accounts[0]!, override: { balance: 99000 } }
    const accounts = assemblePlan(override, await facts()).scenarios[0]!.accounts
    expect(accounts[0]!.balance).toBe(99000)
    // The engine's account doesn't carry the override itself.
    expect(accounts[0]).not.toHaveProperty('override')
  })

  test('each plan account says where it comes from: stored or not, its ledger account, overridden or not', async () => {
    const { facts } = await ledger()
    const override = structuredClone(plan)
    override.scenarios[0]!.accounts[0] = { ...override.scenarios[0]!.accounts[0]!, override: { balance: 1 } }
    const rows = planAccountRows(override.scenarios[0]!, await facts())
    const brief = rows.map((r) => [r.account.type, r.storedIndex, r.ledger?.name, r.ledger?.balance, r.overridden])
    expect(brief).toEqual([
      ['roth_ira', 0, 'roth', 150000, true],
      ['roth_401k', 1, undefined, undefined, false],
      ['cash', null, 'checking', 25000, false],
      ['traditional_401k', null, 'k401', 300000, false],
    ])
    expect(rows[0]!.account.balance).toBe(1)
    expect(rows[0]!.ledger?.asOf).toBe('2026-12-31')
  })

  test('renaming or moving any account leaves the results unchanged (NFR-TEST-15)', async () => {
    const { s, facts } = await ledger()
    const run = async () => {
      const prep = prepare(assemblePlan(plan, await facts()))
      return runDeterministic(prep, prep.people[0].age.fraMonth)
    }
    const before = await run()
    for (const key of ['checking', 'roth', 'k401', 'stuff', 'inherited']) {
      await s.command('accounts', 'patchAccount', {
        id: id('acct', key),
        name: `Renamed ${key}`,
        parentCtgId: id('actg', 'other'),
      })
    }
    expect(await run()).toEqual(before)
  })

  test('the base date: the month after the latest ledger data, never before 2027-01', () => {
    expect(defaultBaseDate('2027-03-14')).toBe('2027-04')
    expect(defaultBaseDate('2027-12-31')).toBe('2028-01')
    expect(defaultBaseDate('2026-05-01')).toBe('2027-01')
    expect(defaultBaseDate(null)).toBe('2027-01')
    expect(balanceDate('2027-03')).toBe('2027-02-28')
  })
})
