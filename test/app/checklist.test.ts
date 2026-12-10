import { expect, test } from 'bun:test'
import { CHECKLIST_STEPS, checklistItems, currentStep } from '@/app/pages/home/Checklist.tsx'

// P10.4 [FR-HLP-4]: the getting-started checklist tracks each setup task from the file's state; P15.11 (Q1): in four
// steps, the ledger, the budget, goals and retirement, in that order.

const empty = {
  accounts: 0,
  roleProblems: 0,
  wagesWithoutTemplate: 0,
  transactions: 0,
  imported: 0,
  budgets: 0,
  goals: 0,
  hasPlan: false,
  adultsWithoutRecord: [],
  workingWithoutRetirement: [],
}

test('a new file has every task to do, each linking to its page', () => {
  const items = checklistItems(empty)
  expect(items.map((i) => i.id)).toEqual([
    'accounts',
    'balances',
    'import',
    'paychecks',
    'budget',
    'goals',
    'earnings',
    'retirement',
  ])
  // No wages account, so no paycheck templates are needed.
  expect(items.filter((i) => i.done).map((i) => i.id)).toEqual(['paychecks'])
  expect(items.find((i) => i.id === 'accounts')!.to).toBe('/onboarding')
})

test('tasks are done as the file fills in; role problems and missing records keep theirs open', () => {
  const full = {
    accounts: 20,
    roleProblems: 0,
    wagesWithoutTemplate: 0,
    transactions: 500,
    imported: 40,
    budgets: 2,
    goals: 3,
    hasPlan: true,
    adultsWithoutRecord: [],
    workingWithoutRetirement: [],
  }
  expect(checklistItems(full).every((i) => i.done)).toBe(true)
  const gaps = checklistItems({ ...full, roleProblems: 2, adultsWithoutRecord: ['Casey'] })
  expect(gaps.filter((i) => !i.done).map((i) => i.id)).toEqual(['accounts', 'earnings'])
  expect(gaps.find((i) => i.id === 'earnings')!.hint).toBe('Missing for Casey')
})

test('the steps go from the ledger to the budget, goals and retirement, one at a time', () => {
  expect(CHECKLIST_STEPS).toEqual(['The ledger', 'The budget', 'Goals', 'Retirement'])
  const items = checklistItems({ ...empty, wagesWithoutTemplate: 1 })
  expect(items.map((i) => [i.id, i.step])).toEqual([
    ['accounts', 1],
    ['balances', 1],
    ['import', 1],
    ['paychecks', 1],
    ['budget', 2],
    ['goals', 3],
    ['earnings', 4],
    ['retirement', 4],
  ])
  // A new household starts with the ledger; with the ledger done the budget is next, then goals, then retirement.
  expect(currentStep(items)).toBe(1)
  const ledger = { ...empty, accounts: 12, transactions: 12, imported: 3, hasPlan: true }
  expect(currentStep(checklistItems(ledger))).toBe(2)
  expect(currentStep(checklistItems({ ...ledger, budgets: 1 }))).toBe(3)
  const goals = { ...ledger, budgets: 1, goals: 2, adultsWithoutRecord: ['Alex'] }
  expect(currentStep(checklistItems(goals))).toBe(4)
  expect(currentStep(checklistItems({ ...goals, adultsWithoutRecord: [] }))).toBe(5)
})
