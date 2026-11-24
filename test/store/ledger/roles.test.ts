import { describe, expect, test } from 'bun:test'
import { genAcctCtgId } from '@/ledger/accountCategories/AcctCtgId.ts'
import { acctCtgIdAssets, acctCtgIdLiabilities } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { genAcctId } from '@/ledger/accounts/AcctId.ts'
import { acctIdNetWorth } from '@/ledger/accounts/NetWorthAccount.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile, openLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { InvalidRequestError, LedgerSession } from '@/store/ledger/session.ts'
import { collect } from '../actionLog/inMemory.ts'

// FR-ROLE-1, FR-ROLE-5, FR-ROLE-6, FR-ROLE-9: roles and role attributes on accounts, through the store session.

async function setup() {
  const db = openBunDriver()
  const opened = await createLedgerFile(db, openBunDriver(), { password: undefined, deviceName: 'Laptop' })
  const session = new LedgerSession(opened.store, opened.origId, () => {})
  const bank = genAcctCtgId()
  await session.command('accountCategories', 'createAccountCategory', {
    id: bank,
    parentCtgId: acctCtgIdAssets,
    acctType: 'ASSET',
    name: 'Bank',
  })
  const loans = genAcctCtgId()
  await session.command('accountCategories', 'createAccountCategory', {
    id: loans,
    parentCtgId: acctCtgIdLiabilities,
    acctType: 'LIABILITY',
    name: 'Loans',
  })
  const account = async (parentCtgId: string, acctType: string, name: string, extra: object = {}) => {
    const id = genAcctId()
    await session.command('accounts', 'createAccount', { id, parentCtgId, acctType, name, ...extra })
    return id
  }
  const get = (id: string) =>
    session.query('accounts', 'findAccountById', [id]) as Promise<{ role: string; roleAttrs: object }>
  return { db, opened, session, bank, loans, account, get }
}

describe('roles on accounts', () => {
  test('a new account takes its type’s generic role, and Net Worth has its fixed role', async () => {
    const { account, bank, get, opened } = await setup()
    const id = await account(bank, 'ASSET', 'Jar')
    expect(await get(id)).toMatchObject({ role: 'other-asset', roleAttrs: {} })
    expect(await get(acctIdNetWorth)).toMatchObject({ role: 'net-worth' })
    // The role is explicit in the change log, not a default applied on replay.
    const [action] = (await collect(opened.store.actionLog.readActionsForAccount(id))) as { payload: object }[]
    expect(action?.payload).toMatchObject({ role: 'other-asset' })
  })

  test('a new account takes the nearest category default role up the tree', async () => {
    const { session, account, bank, get } = await setup()
    await session.command('accountCategories', 'patchAccountCategory', { id: bank, defaultRole: 'checking' })
    const sub = genAcctCtgId()
    await session.command('accountCategories', 'createAccountCategory', {
      id: sub,
      parentCtgId: bank,
      acctType: 'ASSET',
      name: 'Credit union',
    })
    expect((await get(await account(sub, 'ASSET', 'Share draft'))).role).toBe('checking')
    expect((await get(await account(bank, 'ASSET', 'Vault', { role: 'savings' }))).role).toBe('savings')
    await session.command('accountCategories', 'patchAccountCategory', { id: bank, defaultRole: null })
    expect((await get(await account(sub, 'ASSET', 'Other'))).role).toBe('other-asset')
  })

  test('roles must fit the account type; Net Worth’s role is its alone; defaults must fit the category', async () => {
    const { session, account, bank } = await setup()
    await expect(account(bank, 'ASSET', 'Card', { role: 'credit-card' })).rejects.toThrow(
      'Credit card is a role for liability accounts.',
    )
    await expect(account(bank, 'ASSET', 'Equity', { role: 'net-worth' })).rejects.toThrow(InvalidRequestError)
    await expect(
      session.command('accountCategories', 'patchAccountCategory', { id: bank, defaultRole: 'mortgage' }),
    ).rejects.toThrow('Mortgage is a role for liability accounts.')
  })

  test('attributes are checked against the role; links must point at live accounts', async () => {
    const { session, account, bank, loans, get } = await setup()
    const home = await account(bank, 'ASSET', 'House', { role: 'primary-home', roleAttrs: { costBasis: 25_000_000 } })
    await expect(account(loans, 'LIABILITY', 'Bad', { role: 'mortgage', roleAttrs: { rate: 6.5 } })).rejects.toThrow(
      'Interest rate',
    )
    await expect(
      account(loans, 'LIABILITY', 'Gone', { role: 'mortgage', roleAttrs: { securedBy: genAcctId() } }),
    ).rejects.toThrow('That secured by account no longer exists.')
    const loan = await account(loans, 'LIABILITY', 'Mortgage', {
      role: 'mortgage',
      roleAttrs: { rate: 0.0625, payment: 210_000, securedBy: home },
    })
    expect(await get(loan)).toMatchObject({ roleAttrs: { rate: 0.0625, payment: 210_000, securedBy: home } })
    // The home is linked from the mortgage, so it can't be deleted.
    await expect(session.command('accounts', 'deleteAccount', { id: home })).rejects.toThrow('linked from another')
  })

  test('changing the role keeps only the attributes the new role has', async () => {
    const { session, account, bank, get } = await setup()
    const id = await account(bank, 'ASSET', 'Brokerage', {
      role: 'taxable-brokerage',
      roleAttrs: { owner: 'person1', costBasis: 1_000_00 },
    })
    await session.command('accounts', 'patchAccount', { id, role: 'roth-ira' })
    expect(await get(id)).toMatchObject({ role: 'roth-ira', roleAttrs: { owner: 'person1' } })
  })

  test('Net Worth’s role can’t change', async () => {
    const { session } = await setup()
    await expect(
      session.command('accounts', 'patchAccount', { id: acctIdNetWorth, role: 'other-asset' }),
    ).rejects.toThrow('Net Worth can’t be changed.')
  })

  test('roles and attributes survive saving and reopening', async () => {
    const { db, account, bank } = await setup()
    const id = await account(bank, 'ASSET', 'IRA', { role: 'traditional-ira', roleAttrs: { owner: 'person2' } })
    const reopened = await openLedgerFile(db, openBunDriver(), {
      password: undefined,
      deviceName: 'Laptop',
      allowMigration: false,
    })
    expect(await reopened.store.svcs.accounts.findAccountById(id as never)).toMatchObject({
      role: 'traditional-ira',
      roleAttrs: { owner: 'person2' },
    })
  })
})

describe('paycheck templates on wages accounts', () => {
  test('are stored with the account, checked by the rules, and keep their accounts from being deleted', async () => {
    const { session, account, bank, get } = await setup()
    const work = genAcctCtgId()
    await session.command('accountCategories', 'createAccountCategory', {
      id: work,
      parentCtgId: 'actgincome000000000000000000',
      acctType: 'INCOME',
      name: 'Work',
    })
    const checking = await account(bank, 'ASSET', 'Checking', { role: 'checking' })
    const salary = await account(work, 'INCOME', 'Salary', { role: 'wages', roleAttrs: { owner: 'person1' } })
    const paycheck = { gross: 300_000, deposit: checking, deductions: [], employer: [] }
    await session.command('accounts', 'patchAccount', { id: salary, roleAttrs: { owner: 'person1', paycheck } })
    expect((await get(salary)).roleAttrs).toEqual({ owner: 'person1', paycheck })
    await expect(
      session.command('accounts', 'patchAccount', {
        id: salary,
        roleAttrs: { owner: 'person1', paycheck: { ...paycheck, deposit: salary } },
      }),
    ).rejects.toThrow('Net pay can only go to an asset account')
    // Checking is used by the template.
    await expect(session.command('accounts', 'deleteAccount', { id: checking })).rejects.toThrow('linked from another')
  })
})
