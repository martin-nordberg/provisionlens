import { describe, expect, test } from 'bun:test'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { acctCtgIdExpenses, acctCtgIdIncome } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { categoryLineConflict, lineTargetFor, statusProblem } from '@/ledger/budget/lines.ts'
import { flattenRows, type Months, rollup } from '@/ledger/budget/rollup.ts'

// FR-BUD-2, FR-BUD-4, D: OQ-BUD-2, D: OQ-BUD-18: rollups come from the category tree, and a category's line covers
// everything beneath it.

const ctg = (id: string, parentCtgId: string, acctType = 'EXPENSE'): AccountCategory =>
  ({ id, parentCtgId, acctType, name: id, description: '' }) as unknown as AccountCategory
const acct = (id: string, parentCtgId: string, acctType = 'EXPENSE'): Account =>
  ({ id, parentCtgId, acctType, name: id, role: 'other-expense', roleAttrs: {} }) as unknown as Account
const line = (target: { acctId?: string; acctCtgId?: string }, id = 'l'): BudgetLine =>
  ({ id, bdgtId: 'b', description: '', pattern: { kind: 'irregular', annual: 0 }, ...target }) as unknown as BudgetLine

// Expenses › Home (Utilities › Electric, Water; Repairs), Food › Groceries; Income › Salary.
const categories = [
  ctg('home', acctCtgIdExpenses),
  ctg('utilities', 'home'),
  ctg('food', acctCtgIdExpenses),
  ctg('jobs', acctCtgIdIncome, 'INCOME'),
]
const accounts = [
  acct('electric', 'utilities'),
  acct('water', 'utilities'),
  acct('repairs', 'home'),
  acct('groceries', 'food'),
  acct('salary', 'jobs', 'INCOME'),
]
const tree = { accounts, categories }
const flat = (n: number): Months => Array.from({ length: 12 }, () => n)

describe('budget rollups', () => {
  test('category subtotals, type totals and the net come from the tree', () => {
    const amounts = new Map<string, Months>([
      ['electric', flat(100_00)],
      ['water', flat(40_00)],
      ['repairs', flat(60_00)],
      ['groceries', flat(500_00)],
      ['salary', flat(5000_00)],
    ])
    const r = rollup(amounts, accounts, categories)
    const rows = flattenRows(r.types.EXPENSE.rows)
    const total = (id: string) => rows.find((x) => x.id === id)?.total
    expect(total('utilities')).toBe(12 * 140_00)
    expect(total('home')).toBe(12 * 200_00)
    expect(total('food')).toBe(12 * 500_00)
    expect(r.types.EXPENSE.total).toBe(12 * 700_00)
    expect(r.types.INCOME.total).toBe(12 * 5000_00)
    expect(r.net).toEqual(flat(4300_00))
    expect(rows.map((x) => [x.id, x.depth])).toEqual([
      ['food', 0],
      ['groceries', 1],
      ['home', 0],
      ['repairs', 1],
      ['utilities', 1],
      ['electric', 2],
      ['water', 2],
    ])
  })

  test('a category line sits on the category; moving an account moves its amounts, nothing else', () => {
    const amounts = new Map<string, Months>([
      ['utilities', flat(150_00)],
      ['groceries', flat(500_00)],
    ])
    const before = rollup(amounts, accounts, categories)
    const moved = accounts.map((a) => (a.id === 'groceries' ? acct('groceries', 'home') : a))
    const after = rollup(amounts, moved, categories)
    const home = (r: typeof before) => flattenRows(r.types.EXPENSE.rows).find((x) => x.id === 'home')!
    expect(home(before).total).toBe(12 * 150_00)
    expect(home(after).total).toBe(12 * 650_00)
    expect(after.types.EXPENSE.total).toBe(before.types.EXPENSE.total)
    expect(home(before).children.find((c) => c.id === 'utilities')?.keyed).toBe(true)
  })
})

describe('the category-line rule', () => {
  test('a line beneath a category with a line, or a category line above lines, conflicts', () => {
    const onUtilities = line({ acctCtgId: 'utilities' }, 'u')
    expect(categoryLineConflict({ acctId: 'electric' } as never, [onUtilities], tree)?.id as string).toBe('u')
    expect(categoryLineConflict({ acctId: 'repairs' } as never, [onUtilities], tree)).toBeNull()
    expect(categoryLineConflict({ acctCtgId: 'home' } as never, [onUtilities], tree)?.id as string).toBe('u')
    const onElectric = line({ acctId: 'electric' }, 'e')
    expect(categoryLineConflict({ acctCtgId: 'utilities' } as never, [onElectric], tree)?.id as string).toBe('e')
    expect(categoryLineConflict({ acctCtgId: 'food' } as never, [onElectric], tree)).toBeNull()
    // Two lines on one account (a vendor line and the rest) are fine.
    expect(categoryLineConflict({ acctId: 'electric' } as never, [onElectric], tree)).toBeNull()
  })

  test('actuals land on the account’s line, else the nearest category line, else nowhere (unbudgeted)', () => {
    const lines = [line({ acctCtgId: 'home' }), line({ acctId: 'electric' })]
    expect(lineTargetFor('electric', lines, tree)).toEqual({ acctId: 'electric' })
    expect(lineTargetFor('water', lines, tree)).toEqual({ acctCtgId: 'home' })
    expect(lineTargetFor('groceries', lines, tree)).toBeNull()
  })

  test('at most three open budgets and one active', () => {
    const b = (id: string, year: number, status: string) => ({ id, year, status }) as never
    const all = [b('a', 2026, 'active'), b('b', 2027, 'draft'), b('c', 2025, 'closed')]
    expect(statusProblem({ id: 'd', status: 'draft' } as never, all)).toBeNull()
    expect(statusProblem({ id: 'd', status: 'active' } as never, all)).toMatch(/Only one budget/)
    expect(statusProblem({ id: 'd', status: 'draft' } as never, [...all, b('e', 2028, 'draft')])).toMatch(/At most 3/)
    expect(statusProblem({ id: 'c', status: 'closed' } as never, all)).toBeNull()
  })
})
