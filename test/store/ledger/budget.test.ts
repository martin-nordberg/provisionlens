import { describe, expect, test } from 'bun:test'
import { acctCtgIdExpenses, acctCtgIdLiabilities } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { genBdgtId } from '@/ledger/budget/BdgtId.ts'
import { genBdlnId } from '@/ledger/budget/BdlnId.ts'
import { activationPatch } from '@/ledger/budget/lines.ts'
import { inverse } from '@/ledger/compensation.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'
import { MaterializedStore } from '@/store/materialized/MaterializedStore.ts'

// FR-BUD-1, FR-BUD-2, FR-BUD-5, FR-BUD-15, D: OQ-BUD-2, D: OQ-BUD-18: budgets and lines are change-log entities, with
// the budget rules enforced by the store session.

const id = (p: string, n: string) => `${p}${n.padEnd(24, '0').slice(0, 24)}`

async function setup() {
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'T' })
  const s = new LedgerSession(f.store, f.origId, () => {})
  await s.commandBatch([
    {
      entity: 'accountCategories',
      method: 'createAccountCategory',
      input: { id: id('actg', 'utilities'), parentCtgId: acctCtgIdExpenses, acctType: 'EXPENSE', name: 'Utilities' },
    },
    {
      entity: 'accountCategories',
      method: 'createAccountCategory',
      input: { id: id('actg', 'loans'), parentCtgId: acctCtgIdLiabilities, acctType: 'LIABILITY', name: 'Loans' },
    },
    {
      entity: 'accounts',
      method: 'createAccount',
      input: {
        id: id('acct', 'electric'),
        parentCtgId: id('actg', 'utilities'),
        acctType: 'EXPENSE',
        name: 'Electric',
      },
    },
    {
      entity: 'accounts',
      method: 'createAccount',
      input: {
        id: id('acct', 'mortgage'),
        parentCtgId: id('actg', 'loans'),
        acctType: 'LIABILITY',
        name: 'Mortgage',
        role: 'mortgage',
        roleAttrs: { rate: 0.06, payment: 150_000 },
      },
    },
    {
      entity: 'accounts',
      method: 'createAccount',
      input: { id: id('acct', 'card'), parentCtgId: id('actg', 'loans'), acctType: 'LIABILITY', name: 'Card' },
    },
  ])
  return { f, s }
}

const recurring = { kind: 'recurring', amount: 12_000, frequency: { unit: 'month', every: 1 }, anchor: '2027-01-15' }

describe('budgets in the change log', () => {
  test('a budget and its lines are stored, replayed from the log, and undone', async () => {
    const { f, s } = await setup()
    const bdgtId = genBdgtId()
    await s.command('budgets', 'createBudget', { id: bdgtId, year: 2027 })
    const lineId = genBdlnId()
    await s.command('budgetLines', 'createBudgetLine', {
      id: lineId,
      bdgtId,
      acctId: id('acct', 'electric'),
      description: 'Electric',
      pattern: recurring,
    })
    expect((await f.store.svcs.budgets.findBudgetById(bdgtId))?.status).toBe('draft')
    const [stored] = await f.store.svcs.budgetLines.findBudgetLinesByBudget(bdgtId)
    expect(stored?.pattern).toEqual(recurring as never)

    // Moving the line from its account to its category clears the account, and undo puts it back.
    const patch = { id: lineId, acctId: null, acctCtgId: id('actg', 'utilities') }
    await s.command('budgetLines', 'patchBudgetLine', patch)
    const moved = await f.store.svcs.budgetLines.findBudgetLineById(lineId)
    expect([moved?.acctId, moved?.acctCtgId]).toEqual([undefined, id('actg', 'utilities') as never])
    const [back] = inverse({ entity: 'budgetLines', method: 'patchBudgetLine', input: patch }, stored as never)
    expect(back?.input).toEqual({ id: lineId, acctId: id('acct', 'electric'), acctCtgId: null })
    await s.command('budgetLines', back!.method, back!.input)
    expect((await f.store.svcs.budgetLines.findBudgetLineById(lineId))?.acctId).toBe(id('acct', 'electric') as never)

    // Activating keeps the original version (FR-BUD-15).
    const budget = (await f.store.svcs.budgets.findBudgetById(bdgtId))!
    await s.command('budgets', 'patchBudget', activationPatch(budget, [stored!]))
    await s.command('budgetLines', 'patchBudgetLine', { id: lineId, description: 'Electric and gas' })

    const replayed = new MaterializedStore(openBunDriver())
    await f.store.actionLog.replayInto(replayed.cmdSvcs)
    const again = await replayed.qrySvcs.budgets.findBudgetById(bdgtId)
    expect(again?.status).toBe('active')
    expect(again?.original?.[0]?.description).toBe('Electric' as never)
    expect((await replayed.qrySvcs.budgetLines.findBudgetLineById(lineId))?.description).toBe(
      'Electric and gas' as never,
    )
  })

  test('one budget per year, three open, one active; a budget with lines stays', async () => {
    const { s } = await setup()
    const ids = [genBdgtId(), genBdgtId(), genBdgtId()]
    await s.command('budgets', 'createBudget', { id: ids[0], year: 2026, status: 'active' })
    await s.command('budgets', 'createBudget', { id: ids[1], year: 2027 })
    await s.command('budgets', 'createBudget', { id: ids[2], year: 2028 })
    expect(s.command('budgets', 'createBudget', { id: genBdgtId(), year: 2027 })).rejects.toThrow(/already a budget/)
    expect(s.command('budgets', 'createBudget', { id: genBdgtId(), year: 2029 })).rejects.toThrow(/At most 3/)
    expect(s.command('budgets', 'patchBudget', { id: ids[1], status: 'active' })).rejects.toThrow(/Only one/)
    await s.command('budgets', 'patchBudget', { id: ids[0], status: 'closed' })
    await s.command('budgets', 'createBudget', { id: genBdgtId(), year: 2025, status: 'closed' })
    await s.command('budgetLines', 'createBudgetLine', {
      id: genBdlnId(),
      bdgtId: ids[1],
      acctId: id('acct', 'electric'),
      pattern: recurring,
    })
    expect(s.command('budgets', 'deleteBudget', { id: ids[1] })).rejects.toThrow(/still has lines/)
    await s.command('budgets', 'deleteBudget', { id: ids[2] })
  })

  test('the line rules: one target, the category rule, loan payments on loans, closed budgets', async () => {
    const { s } = await setup()
    const bdgtId = genBdgtId()
    await s.command('budgets', 'createBudget', { id: bdgtId, year: 2027 })
    const add = (input: object) =>
      s.command('budgetLines', 'createBudgetLine', { id: genBdlnId(), bdgtId, pattern: recurring, ...input })
    await expect(add({})).rejects.toThrow(/one account or one category/)
    await expect(add({ acctId: id('acct', 'electric'), acctCtgId: id('actg', 'utilities') })).rejects.toThrow(
      /one account/,
    )
    await expect(add({ acctCtgId: acctCtgIdExpenses })).rejects.toThrow(/top-level/)
    await add({ acctCtgId: id('actg', 'utilities') })
    await expect(add({ acctId: id('acct', 'electric') })).rejects.toThrow(/category above/)
    const loan = { kind: 'loan-payment', day: 1 }
    await add({ acctId: id('acct', 'mortgage'), pattern: loan })
    await expect(add({ acctId: id('acct', 'card'), pattern: loan })).rejects.toThrow(/loan’s account/)
    await s.command('budgets', 'patchBudget', { id: bdgtId, status: 'closed' })
    await expect(add({ acctId: id('acct', 'card') })).rejects.toThrow(/closed/)
  })

  test('a malformed pattern is refused by its schema', async () => {
    const { s } = await setup()
    const bdgtId = genBdgtId()
    await s.command('budgets', 'createBudget', { id: bdgtId, year: 2027 })
    const add = (pattern: object) =>
      s.command('budgetLines', 'createBudgetLine', { id: genBdlnId(), bdgtId, acctId: id('acct', 'electric'), pattern })
    await expect(add({ kind: 'seasonal', annual: 100 })).rejects.toThrow(/12 monthly amounts/)
    await expect(add({ ...recurring, end: '2026-12-31' })).rejects.toThrow(/ends after/)
    await expect(add({ kind: 'percentage', rate: 1.5, base: 'gross-income' })).rejects.toThrow()
  })
})
